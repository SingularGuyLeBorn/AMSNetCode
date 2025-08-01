// FILE: src/pages/Annotation/workspaceServiceAnnotation.ts
import { saveAs } from 'file-saver';
import { IDBPDatabase, openDB } from 'idb';
import JSZip from 'jszip';
import { ApiResponse, ApiComponent, ClassInfo as BoxClassInfo } from 'src/pages/Annotation/constants';

// ===================================================================
// 类型定义 (Type Definitions)
// ===================================================================
interface StoredFiles {
  baseName: string;
  pngFile: File;
  jsonFile?: File;
}

interface WorkspaceInfo {
  imageKeys: string[];
  lastIndex: number;
}

// ===================================================================
// IndexedDB 数据库配置 (IndexedDB Configuration)
// ===================================================================
const DB_NAME = 'BedrockAnnotationDB';
const DB_VERSION = 3; // Version incremented to handle schema change
const WORKSPACE_STORE = 'workspace';
const FILES_STORE = 'files';

let dbPromise: Promise<IDBPDatabase> | null = null;

const getDb = (): Promise<IDBPDatabase> => {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db: IDBPDatabase, oldVersion: number) {
        // More robust upgrade path
        if (oldVersion < 3) {
          // If the files store from an older version exists and has 'yoloFile',
          // it needs to be rebuilt. The simplest way is to delete and recreate.
          if (db.objectStoreNames.contains(FILES_STORE)) {
            db.deleteObjectStore(FILES_STORE);
          }
          db.createObjectStore(FILES_STORE, { keyPath: 'baseName' });
        }

        if (!db.objectStoreNames.contains(WORKSPACE_STORE)) {
          db.createObjectStore(WORKSPACE_STORE);
        }
      },
    });
  }
  return dbPromise;
};

// ===================================================================
// 辅助函数 (Helper Functions)
// ===================================================================
const getBaseName = (fileName: string): string => fileName.substring(0, fileName.lastIndexOf('.')) || fileName;

const getTimestamp = (): string => {
  const now = new Date();
  const YYYY = now.getFullYear();
  const MM = (now.getMonth() + 1).toString().padStart(2, '0');
  const DD = now.getDate().toString().padStart(2, '0');
  const HH = now.getHours().toString().padStart(2, '0');
  const mm = now.getMinutes().toString().padStart(2, '0');
  const ss = now.getSeconds().toString().padStart(2, '0');
  return `${YYYY}-${MM}-${DD}_${HH}-${mm}-${ss}`;
};

// ===================================================================
// 文件系统服务 (File System Service)
// ===================================================================
async function initializeSourceWorkspace(files: File[], onProgress: (progress: { loaded: number; total: number }) => void): Promise<WorkspaceInfo> {
  const fileMap: Map<string, Partial<StoredFiles>> = new Map();
  const totalFiles = files.length;
  let processedFiles = 0;
  onProgress({ loaded: processedFiles, total: totalFiles });

  for (const file of files) {
    const pathParts = (file as any).webkitRelativePath.split('/');
    const name = pathParts[pathParts.length - 1];
    if (!name) continue;

    const baseName = getBaseName(name);
    if (!fileMap.has(baseName)) {
      fileMap.set(baseName, { baseName });
    }

    const entry = fileMap.get(baseName)!;
    const lowerCaseName = name.toLowerCase();

    if (lowerCaseName.endsWith('.png')) {
      entry.pngFile = new File([file], name, { type: file.type });
    } else if (lowerCaseName.endsWith('.json')) {
      entry.jsonFile = new File([file], name, { type: file.type });
    }
    // .txt 文件将被忽略，因为它们现在是派生数据

    processedFiles++;
    if(processedFiles % 100 === 0) {
      onProgress({ loaded: processedFiles, total: totalFiles });
    }
  }
  onProgress({ loaded: totalFiles, total: totalFiles });

  const db = await getDb();
  await db.clear(WORKSPACE_STORE);
  await db.clear(FILES_STORE);
  const tx = db.transaction(FILES_STORE, 'readwrite');
  const store = tx.objectStore(FILES_STORE);
  const validEntries = Array.from(fileMap.values()).filter((entry): entry is StoredFiles => !!entry.pngFile);

  for (const entry of validEntries) {
    await store.put(entry);
  }

  await tx.done;

  const imageKeys = validEntries
    .map(e => e.pngFile.name)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const workspaceInfo: WorkspaceInfo = {
    imageKeys,
    lastIndex: 0,
  };

  await db.put(WORKSPACE_STORE, workspaceInfo, 'current');
  return workspaceInfo;
}

async function updateJsonForImage(imageKey: string, newJsonContent: string): Promise<void> {
  const db = await getDb();
  const baseName = getBaseName(imageKey);
  const tx = db.transaction(FILES_STORE, 'readwrite');
  const store = tx.objectStore(FILES_STORE);
  const fileEntry = await store.get(baseName);

  if (!fileEntry) {
    console.warn(`Attempted to update JSON for a non-existent file: ${imageKey}`);
    return;
  }

  // 修正：直接赋值，移除冗余变量
  fileEntry.jsonFile = new File([newJsonContent], `${baseName}.json`, { type: 'application/json' });

  // --- 修正：删除旧的、可能已过时的 yoloFile，因为它现在是派生数据 ---
  if (fileEntry.yoloFile) {
    delete fileEntry.yoloFile;
  }

  await store.put(fileEntry);
  await tx.done;
}

// 这是一个辅助函数，因为它需要在service和组件代码中共享
// 通常可以放在一个公共的utils文件中
const convertCpntsToYolo = (cpnts: ApiComponent[], imageWidth: number, imageHeight: number, classMap: { [key: number]: BoxClassInfo }): string => {
  if (!Array.isArray(cpnts) || imageWidth === 0 || imageHeight === 0) return "";
  const yoloLines: string[] = [];
  const existingNames: { [key: string]: number } = {};
  const labelToClassIdxMap = new Map(Object.entries(classMap).map(([idx, info]) => [info.label, parseInt(idx, 10)]));

  cpnts.forEach(cpnt => {
    if (typeof cpnt.t === 'undefined' || typeof cpnt.b === 'undefined' || typeof cpnt.l === 'undefined' || typeof cpnt.r === 'undefined' || typeof cpnt.type === 'undefined') {
      console.warn('Skipping invalid cpnt object:', cpnt);
      return;
    }
    const { t: top, b: bottom, l: left, r: right, type } = cpnt;
    const classIndex = labelToClassIdxMap.get(type);

    if (classIndex === undefined) {
      console.warn(`Category "${type}" not found in classMap`);
      return;
    }

    const absWidth = right - left;
    const absHeight = bottom - top;
    const absCenterX = left + absWidth / 2;
    const absCenterY = top + absHeight / 2;

    const relX = absCenterX / imageWidth;
    const relY = absCenterY / imageHeight;
    const relW = absWidth / imageWidth;
    const relH = absHeight / imageHeight;

    const baseName = type;
    const counter = (existingNames[baseName] || 0) + 1;
    existingNames[baseName] = counter;
    const uniqueName = (cpnt as any).name || `${baseName}_${counter - 1}`;
    yoloLines.push(`${uniqueName} ${classIndex} ${relX.toFixed(6)} ${relY.toFixed(6)} ${relW.toFixed(6)} ${relH.toFixed(6)}`);
  });
  return yoloLines.join('\n');
};

async function saveWorkspace(classMap: { [key: number]: BoxClassInfo }): Promise<boolean> {
  const db = await getDb();
  const workspaceInfo = await db.get(WORKSPACE_STORE, 'current');
  if (!workspaceInfo) throw new Error("无活动工作区。");

  const zip = new JSZip();
  const exportFolderName = `BedrockExport_${getTimestamp()}`;
  const exportFolder = zip.folder(exportFolderName);

  if (!exportFolder) throw new Error("无法创建ZIP文件夹。");

  const imageElementPromises: Promise<{key: string, img: HTMLImageElement}>[] = [];
  const imageKeys = workspaceInfo.imageKeys;
  for (const imageKey of imageKeys) {
    const sourceFiles = await db.get(FILES_STORE, getBaseName(imageKey));
    if(sourceFiles && sourceFiles.pngFile) {
      imageElementPromises.push(new Promise(resolve => {
        const img = new Image();
        img.onload = () => resolve({key: imageKey, img});
        img.onerror = () => resolve({key: imageKey, img}); // Resolve even on error to not block Promise.all
        img.src = URL.createObjectURL(sourceFiles.pngFile);
      }));
    }
  }
  const images = await Promise.all(imageElementPromises);
  const imageMap = new Map(images.map(i => [i.key, i.img]));


  for (const imageKey of imageKeys) {
    const baseName = getBaseName(imageKey);
    const sourceFiles = await db.get(FILES_STORE, baseName);
    if (!sourceFiles) continue;

    exportFolder.file(imageKey, sourceFiles.pngFile);

    if (sourceFiles.jsonFile) {
      const jsonContent = await sourceFiles.jsonFile.text();
      exportFolder.file(`${baseName}.json`, jsonContent);

      // 从JSON动态生成YOLO .txt文件
      try {
        const apiData: ApiResponse = JSON.parse(jsonContent);
        if (apiData.cpnts && apiData.cpnts.length > 0) {
          const imageElement = imageMap.get(imageKey);
          if (imageElement && imageElement.width > 0) {
            const yoloString = convertCpntsToYolo(apiData.cpnts, imageElement.width, imageElement.height, classMap);
            if (yoloString) {
              exportFolder.file(`${baseName}.txt`, yoloString);
            }
          }
        }
      } catch(e) {
        console.error(`Failed to generate YOLO for ${imageKey} during export:`, e);
      }
    }
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  saveAs(zipBlob, `${exportFolderName}.zip`);

  return true;
}


async function restoreWorkspace(): Promise<WorkspaceInfo | null> {
  try {
    const db = await getDb();
    const workspaceInfo = await db.get(WORKSPACE_STORE, 'current');
    if (!workspaceInfo || !workspaceInfo.imageKeys || workspaceInfo.imageKeys.length === 0) {
      await clearWorkspace();
      return null;
    }
    const firstImageKey = workspaceInfo.imageKeys[0];
    const firstFileBaseName = getBaseName(firstImageKey);
    const fileEntry = await db.get(FILES_STORE, firstFileBaseName);
    if (!fileEntry || !fileEntry.pngFile) {
      console.error("工作区数据不完整，清理并重置。");
      await clearWorkspace();
      return null;
    }
    // Migration logic from old structure if necessary
    if ((workspaceInfo as any).lastFileOperateIndex !== undefined) {
      workspaceInfo.lastIndex = (workspaceInfo as any).lastFileOperateIndex;
      delete (workspaceInfo as any).lastFileOperateIndex;
      delete (workspaceInfo as any).lastMaskOperateIndex;
      await db.put(WORKSPACE_STORE, workspaceInfo, 'current');
    }
    return workspaceInfo as WorkspaceInfo;
  } catch (error) {
    console.error("恢复工作区失败:", error);
    await clearWorkspace();
    return null;
  }
}

async function loadDataForImage(imageKey: string): Promise<{ pngFile: File; jsonContent: string | null; }> {
  const db = await getDb();
  const baseName = getBaseName(imageKey);
  const files = await db.get(FILES_STORE, baseName);
  if (!files) throw new Error(`在IndexedDB中找不到文件: ${imageKey}`);
  const { pngFile, jsonFile } = files;
  return {
    pngFile,
    jsonContent: jsonFile ? await jsonFile.text() : null,
  };
}

async function saveLastIndex(index: number) {
  const db = await getDb();
  const workspaceInfo = await db.get(WORKSPACE_STORE, 'current');
  if (workspaceInfo) {
    const updatedInfo: WorkspaceInfo = { ...workspaceInfo, lastIndex: index };
    await db.put(WORKSPACE_STORE, updatedInfo, 'current');
  }
}

async function clearWorkspace() {
  try {
    const db = await getDb();
    await db.clear(WORKSPACE_STORE);
    await db.clear(FILES_STORE);
  } catch (error) {
    console.error("清理工作区时出错:", error);
  }
}

// === 在函数 clearWorkspace() 之后增加新函数 ===

async function addImages(files: File[], onProgress: (progress: { loaded: number; total: number }) => void): Promise<string[]> {
  const db = await getDb();
  const workspaceInfo = await db.get(WORKSPACE_STORE, 'current');
  if (!workspaceInfo) {
    throw new Error("Cannot add images to a non-existent workspace.");
  }

  const fileMap: Map<string, Partial<StoredFiles>> = new Map();
  const totalFiles = files.length;
  let processedFiles = 0;
  onProgress({ loaded: processedFiles, total: totalFiles });

  for (const file of files) {
    const name = file.name;
    if (!name) continue;

    const baseName = getBaseName(name);
    if (!fileMap.has(baseName)) {
      fileMap.set(baseName, { baseName });
    }
    const entry = fileMap.get(baseName)!;
    const lowerCaseName = name.toLowerCase();

    if (lowerCaseName.endsWith('.png')) {
      entry.pngFile = new File([file], name, { type: file.type });
    } else if (lowerCaseName.endsWith('.json')) {
      entry.jsonFile = new File([file], name, { type: file.type });
    }
    processedFiles++;
    onProgress({ loaded: processedFiles, total: totalFiles });
  }

  const tx = db.transaction(FILES_STORE, 'readwrite');
  const store = tx.objectStore(FILES_STORE);
  const validNewEntries = Array.from(fileMap.values()).filter((entry): entry is StoredFiles => !!entry.pngFile);

  for (const entry of validNewEntries) {
    // Check if it already exists to avoid duplicates
    const existing = await store.get(entry.baseName);
    if (!existing) {
      await store.put(entry);
    }
  }
  await tx.done;

  const newImageKeys = validNewEntries.map(e => e.pngFile.name);
  const updatedImageKeys = [...new Set([...workspaceInfo.imageKeys, ...newImageKeys])]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const updatedWorkspaceInfo: WorkspaceInfo = {
    ...workspaceInfo,
    imageKeys: updatedImageKeys,
  };

  await db.put(WORKSPACE_STORE, updatedWorkspaceInfo, 'current');
  return updatedImageKeys;
}


async function deleteImage(imageKeyToDelete: string): Promise<string[]> {
  const db = await getDb();
  const baseName = getBaseName(imageKeyToDelete);

  // First, remove the file data
  await db.delete(FILES_STORE, baseName);

  // Then, update the workspace info
  const workspaceInfo = await db.get(WORKSPACE_STORE, 'current');
  if (!workspaceInfo) {
    console.warn("Workspace info not found while trying to delete an image.");
    return [];
  }

  const newImageKeys = workspaceInfo.imageKeys.filter((key: string) => key !== imageKeyToDelete);
  const updatedWorkspaceInfo: WorkspaceInfo = {
    ...workspaceInfo,
    imageKeys: newImageKeys,
  };

  await db.put(WORKSPACE_STORE, updatedWorkspaceInfo, 'current');
  return newImageKeys;
}


// === 替换对象: workspaceServiceAnnotation ===
export const workspaceServiceAnnotation = {
  initializeSourceWorkspace,
  restoreWorkspace,
  loadDataForImage,
  saveLastIndex,
  saveWorkspace,
  updateJsonForImage,
  addImages, // <-- 新增
  deleteImage, // <-- 新增
};
