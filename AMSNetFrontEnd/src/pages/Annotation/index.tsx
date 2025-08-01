// FILE: src/pages/Annotation/index.tsx
import { useModel } from '@umijs/max';
import React, { ChangeEvent, MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';

// --- Ant Design & FontAwesome Imports ---
import {
  Alert,
  Button,
  Collapse,
  Descriptions,
  Divider,
  Flex,
  Form,
  Input,
  InputNumber,
  Layout,
  List,
  Modal,
  Radio,
  RadioChangeEvent,
  Select,
  Space,
  Spin,
  Switch,
  Tabs,
  Tooltip,
  Typography,
  message,
} from 'antd';
import {
  faBook,
  faChevronLeft,
  faChevronRight,
  faCog,
  faCubes,
  faDatabase,
  faDrawPolygon,
  faEraser,
  faFileExport,
  faFileImport,
  faFolderTree,
  faHistory,
  faList,
  faMinusCircle,
  faMousePointer,
  faPaintBrush,
  faPen,
  faPlus,
  faProjectDiagram,
  faRedo,
  faRobot,
  faSearchPlus,
  faTags,
  faTrash,
  faUndo,
} from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { saveAs } from 'file-saver';


// --- Local Imports ---
import { workspaceServiceAnnotation as workspaceService } from '@/models/workspaceServiceAnnotation';
import {
  createNode,
  findNode,
  updateNode,
} from '@/pages/GraphOperate/apiFunctions';
import {
  ApiComponent,
  ApiKeyPoint,
  ApiResponse,
  ClassInfo as BoxClassInfo,
  Point,
  ViewAnnotation,
  ViewBoxAnnotation,
  ViewDiagonalAnnotation,
  AnnotationOperation,
  translations,
} from './constants';
import './index.css';

// --- Component-Level Constants & Type Definitions ---
const { Title, Text } = Typography;
const { Panel } = Collapse;
const { Option } = Select;
const { TabPane } = Tabs;
const { Sider, Content, Header } = Layout;

const RESIZE_HANDLE_SIZE = 8;
const MAGNIFIER_SIZE = 150;
const MAGNIFIER_ZOOM = 3;
const DIAGONAL_HANDLE_SIZE = 10;

type BoxResizeHandle = 'topLeft' | 'top' | 'topRight' | 'left' | 'right' | 'bottomLeft' | 'bottom' | 'bottomRight';
type MaskResizeHandle = BoxResizeHandle | 'start' | 'end';

type DraggingState = {
  type: 'move' | 'resize' | 'region-select' | 'magnifier-drag';
  targetId?: string;
  handle?: MaskResizeHandle;
  startMousePos: Point;
  startAnnotationState?: ViewAnnotation;
  startYoloData?: { relX: number; relY: number };
  startAbsBox?: { x: number; y: number; w: number; h: number };
  startFullYoloLine?: string;
  offset?: Point;
} | null;

type RegionSelectBox = { start: Point; end: Point } | null;
type RegionDeleteMode = 'contain' | 'intersect';
type Property = { key: string; value: any };
type ChatMessage = { sender: 'user' | 'ai'; content: string | object; timestamp: string };
type KGFeedback = {
  type: 'success' | 'error' | 'info' | 'warning';
  message: string;
  data?: any;
  timestamp: string;
} | null;

interface ImageDetails {
  name: string;
  element: HTMLImageElement;
  width: number;
  height: number;
  originalFile: File;
}

// ===================================================================
// Helper Functions
// ===================================================================

const generateUniqueId = (): string => `anno_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

const generateRandomColor = (): string => '#' + Math.floor(Math.random() * 16777215).toString(16).padStart(6, '0');

const getBaseName = (fileName: string): string => fileName.substring(0, fileName.lastIndexOf('.')) || fileName;

const preloadImage = (file: File, signal?: AbortSignal): Promise<HTMLImageElement> => {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    const cleanup = () => {
      URL.revokeObjectURL(url);
      if (signal) signal.removeEventListener('abort', abortHandler);
    };
    const abortHandler = () => {
      cleanup();
      reject(new DOMException('Aborted', 'AbortError'));
    };
    if (signal) signal.addEventListener('abort', abortHandler);
    img.onload = () => {
      cleanup();
      resolve(img);
    };
    img.onerror = (err) => {
      cleanup();
      reject(err);
    };
    img.src = url;
  });
};

const TruncatedText: React.FC<{ text: any; maxWidth?: number }> = ({ text, maxWidth = 200 }) => {
  const stringText = String(text);
  return (
    <span title={stringText} style={{ display: 'inline-block', maxWidth: maxWidth, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', verticalAlign: 'bottom', }} >
              {stringText}
          </span>
  );
};

// ===================================================================
// Helper Functions (确保 isMaskOperation 在这里, Annotation 组件外部)
// ===================================================================

// ===================================================================
// Data Conversion & Parsing Functions
// ===================================================================

// --- Mask Mode ---
const convertViewToApi = (viewAnnotations: ViewAnnotation[]): Pick<ApiResponse, 'key_points' | 'segments' | 'cpnts'> => {
  const key_points: ApiKeyPoint[] = [];
  const segments: any[] = [];
  const cpnts: ApiComponent[] = [];
  const pointMap = new Map<string, number>();
  let kptIdCounter = 0;

  const getOrCreateKeyPoint = (p: Point, net: string): number => {
    const key = `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
    if (pointMap.has(key)) {
      return pointMap.get(key)!;
    }
    const newId = kptIdCounter++;
    key_points.push({ id: newId, net, type: 'end', x: p.x, y: p.y, port_id: newId });
    pointMap.set(key, newId);
    return newId;
  };

  if (!Array.isArray(viewAnnotations)) {
    return { key_points: [], segments: [], cpnts: [] };
  }

  viewAnnotations.forEach(anno => {
    if ('points' in anno) {
      const srcId = getOrCreateKeyPoint(anno.points[0], anno.category);
      const dstId = getOrCreateKeyPoint(anno.points[1], anno.category);
      segments.push({ src_key_point_id: srcId, dst_key_point_id: dstId });
    } else if ('width' in anno) {
      cpnts.push({
        t: anno.y,
        b: anno.y + anno.height,
        l: anno.x,
        r: anno.x + anno.width,
        type: anno.category,
      });
    }
  });

  return { key_points, segments, cpnts };
};

// --- Box Mode ---
const parseJsonContent = (jsonContent: string | null): ApiResponse => {
  try {
    if (!jsonContent || jsonContent.trim() === "" || jsonContent.trim() === "{}") {
      return { local: {}, global: {} };
    }
    const parsed = JSON.parse(jsonContent);
    if (typeof parsed.local !== 'object') parsed.local = {};
    if (typeof parsed.global !== 'object') parsed.global = {};
    return parsed;
  } catch (e) {
    console.error("Failed to parse JSON for staining tool, returning default object.", e);
    return { local: {}, global: {} };
  }
};

const stringifyJsonContent = (jsonObj: ApiResponse | null): string => {
  if (!jsonObj) return "{}";
  return JSON.stringify(jsonObj, null, 2);
};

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

/**
 * NEW: Converts YOLO format string to an array of ApiComponent objects.
 */
const convertYoloToCpnts = (yoloContent: string | null, imageWidth: number, imageHeight: number, classMap: { [key: number]: BoxClassInfo }): ApiComponent[] => {
  if (!yoloContent || imageWidth === 0 || imageHeight === 0) return [];

  const cpnts: ApiComponent[] = [];
  const lines = yoloContent.split('\n').filter(Boolean);

  lines.forEach(line => {
    const parts = line.split(' ');
    if (parts.length < 6) return;

    const name = parts[0];
    const classIdx = parseInt(parts[1], 10);
    const relX = parseFloat(parts[2]);
    const relY = parseFloat(parts[3]);
    const relW = parseFloat(parts[4]);
    const relH = parseFloat(parts[5]);

    if (isNaN(classIdx) || isNaN(relX) || isNaN(relY) || isNaN(relW) || isNaN(relH)) return;

    const absWidth = relW * imageWidth;
    const absHeight = relH * imageHeight;
    const absCenterX = relX * imageWidth;
    const absCenterY = relY * imageHeight;

    const l = absCenterX - absWidth / 2;
    const r = absCenterX + absWidth / 2;
    const t = absCenterY - absHeight / 2;
    const b = absCenterY + absHeight / 2;

    const type = classMap[classIdx]?.label || 'unknown';

    cpnts.push({ l, t, r, b, type, name });
  });

  return cpnts;
};

const Annotation: React.FC = () => {
  const { initialState } = useModel('@@initialState');

  // ===================================================================
  // Global State from Umi Model
  // ===================================================================
  const {
    activeMode,
    imageKeys, setImageKeys,
    currentIndex, setCurrentIndex,
    isAppBusy, setAppBusy,
    box_classMap, setBox_classMap,
    box_dirtyJson,
    box_kgComponentMap, setBox_kgComponentMap,
    box_kgTypeMap, setBox_kgTypeMap,
    mask_categories, setMask_categories,
    mask_categoryColors, setMask_categoryColors,
    mask_selectedAnnotationId, setMask_selectedAnnotationId,
    operationHistory, setOperationHistory,
    redoHistory, setRedoHistory,
  } = useModel('annotationStore');


  // ===================================================================
  // Local Component State
  // ===================================================================
  const [currentLang, setCurrentLang] = useState(initialState?.language || 'zh');
  const t = useMemo(() => translations[currentLang], [currentLang]);

  const [currentImageDetails, setCurrentImageDetails] = useState<ImageDetails | null>(null);
  const [isTransitioning, setIsTransitioning] = useState<boolean>(false);
  const [isAiAnnotating, setIsAiAnnotating] = useState(false);

  // UI State
  const [isInspectorVisible, setIsInspectorVisible] = useState<boolean>(true);
  const [inspectorWidth, setInspectorWidth] = useState<number>(350);
  const [isResizingInspector, setIsResizingInspector] = useState<boolean>(false);
  const [isExplorerVisible, setIsExplorerVisible] = useState<boolean>(true);
  const [explorerWidth, setExplorerWidth] = useState<number>(250);
  const [isResizingExplorer, setIsResizingExplorer] = useState<boolean>(false);
  const [fileSearchTerm, setFileSearchTerm] = useState('');

  // Canvas Interaction State
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const magnifierCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const [draggingState, setDraggingState] = useState<DraggingState>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [mouseDownCoords, setMouseDownCoords] = useState<Point>({ x: 0, y: 0 });
  const [canvasImageData, setCanvasImageData] = useState<ImageData | null>(null);
  const [canvasMousePos, setCanvasMousePos] = useState<Point>({ x: 0, y: 0 });
  const [isMouseOnCanvas, setIsMouseOnCanvas] = useState(false);
  const [regionSelectBox, setRegionSelectBox] = useState<RegionSelectBox | null>(null);
  const [regionDeleteMode, setRegionDeleteMode] = useState<RegionDeleteMode>('contain');

  const [previewAnnotation, setPreviewAnnotation] = useState<ViewAnnotation | null>(null);


  // Magnifier State
  const [isMagnifierVisible, setIsMagnifierVisible] = useState(false);
  const [magnifierPos, setMagnifierPos] = useState<Point>({ x: 900, y: 200 });


  // Mode-specific UI State
  const [mask_currentCategory, setMask_currentCategory] = useState<string>(mask_categories[0] || "");
  const [mask_currentLineWidth, setMask_currentLineWidth] = useState<number>(2);
  const [mask_showCategoryInBox, setMask_showCategoryInBox] = useState<boolean>(true);
  const [box_currentClassIndex, setBox_currentClassIndex] = useState<number>(0);
  const [box_selectedJsonName, setBox_selectedJsonName] = useState<string | null>(null);
  const [box_selectedJsonType, setBox_selectedJsonType] = useState<string | null>(null);
  const [box_selectedBoxName, setBox_selectedBoxName] = useState<string | null>(null);
  const [box_hoveredHandle, setBox_hoveredHandle] = useState<BoxResizeHandle | null>(null);

  // Unified Tool State
  const [activeTool, setActiveTool] = useState<'select' | 'rectangle' | 'diagonal' | 'delete' | 'region-delete' | 'draw' | 'stain'>('select');

  // KG State (Box mode)
  const [kgNodeProps, setKgNodeProps] = useState<Property[]>([]);
  const [kgFeedback, setKgFeedback] = useState<KGFeedback>(null);
  const [isKgSyncing, setIsKgSyncing] = useState(false);
  const [isNodeKnownToExist, setIsNodeKnownToExist] = useState<boolean>(false);
  const [isKgDirty, setIsKgDirty] = useState<boolean>(false);
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const [userChatInput, setUserChatInput] = useState('');
  const [isAiResponding, setIsAiResponding] = useState(false);
  const [newComponentName, setNewComponentName] = useState('');
  const [newComponentType, setNewComponentType] = useState('');
  const [kgForm] = Form.useForm();

  // Refs for file inputs
  const classesFileRef = useRef<HTMLInputElement>(null);
  const addImagesFileRef = useRef<HTMLInputElement>(null);

  // === 在 Annotation 组件内部增加新代码 ===

  // --- Image Add/Delete Handlers ---

  const handleImageAdd = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    setAppBusy(true);
    message.loading({ content: `正在添加 ${files.length} 个文件...`, key: 'add-images', duration: 0 });

    try {
      const allFiles = Array.from(files);
      const newImageKeys = await workspaceService.addImages(allFiles, (progress) => {
        message.loading({
          content: `正在处理文件: ${progress.loaded}/${progress.total}`,
          key: 'add-images',
          duration: 0
        });
      });

      setImageKeys(newImageKeys);
      message.success({ content: `成功添加 ${files.length} 个新文件。`, key: 'add-images', duration: 3 });

    } catch (error: any) {
      console.error("Failed to add images:", error);
      message.error({ content: `添加文件失败: ${error.message}`, key: 'add-images', duration: 5 });
    } finally {
      setAppBusy(false);
      // Reset the input value to allow selecting the same file(s) again
      if (event.target) {
        event.target.value = '';
      }
    }
  };

  const handleImageDelete = (imageKeyToDelete: string, indexToDelete: number) => {
    Modal.confirm({
      title: `确认删除图片 "${imageKeyToDelete}"?`,
      content: "此操作将从工作区永久删除该图片及其所有标注数据，且无法撤销。",
      okText: t.confirmDelete,
      okType: 'danger',
      cancelText: t.cancel,
      onOk: async () => {
        setAppBusy(true);
        message.loading({ content: `正在删除 ${imageKeyToDelete}...`, key: 'delete-image' });

        try {
          // 在状态更新前保存当前更改
          if (currentImageKey && currentJsonContent) {
            await workspaceService.updateJsonForImage(currentImageKey, currentJsonContent);
          }

          const newImageKeys = await workspaceService.deleteImage(imageKeyToDelete);

          // 更新历史记录状态
          const newOpHistory: { [key: number]: AnnotationOperation[] } = {};
          const newRedoHistory: { [key: number]: (AnnotationOperation & { currentJsonContent: string | null })[] } = {};

          Object.entries(operationHistory).forEach(([idxStr, history]) => {
            const idx = parseInt(idxStr, 10);
            if (idx < indexToDelete) newOpHistory[idx] = history;
            else if (idx > indexToDelete) newOpHistory[idx - 1] = history;
          });
          Object.entries(redoHistory).forEach(([idxStr, history]) => {
            const idx = parseInt(idxStr, 10);
            if (idx < indexToDelete) newRedoHistory[idx] = history;
            else if (idx > indexToDelete) newRedoHistory[idx - 1] = history;
          });

          setOperationHistory(newOpHistory);
          setRedoHistory(newRedoHistory);

          // 更新UI状态
          setImageKeys(newImageKeys);

          // 调整当前索引
          if (newImageKeys.length === 0) {
            setCurrentIndex(0);
            setCurrentImageDetails(null);
            setCurrentJsonContent(null);
          } else if (currentIndex === indexToDelete) {
            // 如果删除的是当前项，则跳转到同一位置的新项，或最后一项
            const newIndex = Math.min(currentIndex, newImageKeys.length - 1);
            setCurrentIndex(newIndex);
          } else if (currentIndex > indexToDelete) {
            // 如果删除的是当前项之前的项，则索引减一
            setCurrentIndex(currentIndex - 1);
          }

          message.success({ content: `图片 "${imageKeyToDelete}" 已删除。`, key: 'delete-image', duration: 3 });

        } catch (error: any) {
          console.error("Failed to delete image:", error);
          message.error({ content: `删除失败: ${error.message}`, key: 'delete-image', duration: 5 });
        } finally {
          setAppBusy(false);
        }
      },
    });
  };

  // ===================================================================
  // Single Source of Truth & Derived Data
  // ===================================================================

  // SINGLE SOURCE OF TRUTH (单一事实来源)
  const [currentJsonContent, setCurrentJsonContent] = useState<string | null>(null);

  // --- DERIVED VIEW MODELS (派生自 currentJsonContent) ---

  // 1. 派生出 YOLO 格式字符串
  const currentYoloContent = useMemo<string>(() => {
    if (!currentJsonContent || !currentImageDetails) return "";
    const apiData = parseJsonContent(currentJsonContent);
    return convertCpntsToYolo(apiData.cpnts || [], currentImageDetails.width, currentImageDetails.height, box_classMap);
  }, [currentJsonContent, currentImageDetails, box_classMap]);

  // 2. 派生出用于渲染和查找的已解析 YOLO 对象数组
  const box_parsedYoloData = useMemo(() => {
    // 修正：现在它依赖于 currentYoloContent，而不是 currentJsonContent
    return (currentYoloContent || '').split('\n').filter(Boolean).map(line => {
      const parts = line.split(' ');
      if (parts.length < 6) return null;
      const [name, classIdx, x, y, w, h] = parts;
      return { name, classIdx: parseInt(classIdx, 10), x: parseFloat(x), y: parseFloat(y), w: parseFloat(w), h: parseFloat(h) };
    }).filter((item): item is { name: string; classIdx: number; x: number; y: number; w: number; h: number; } => item !== null && !isNaN(item.classIdx));
  }, [currentYoloContent]); // 修正了依赖项

  // 3. 派生出用于渲染所有标注（框和线）的视图模型
  const localAnnotations = useMemo<ViewAnnotation[]>(() => {
    if (!currentJsonContent) return [];
    const apiData = parseJsonContent(currentJsonContent);
    const viewAnnos: ViewAnnotation[] = [];

    // 从 cpnts 创建 Box 视图
    apiData.cpnts?.forEach((cpnt, index) => {
      const classEntry = Object.entries(box_classMap).find(([_, info]) => info.label === cpnt.type);
      const color = classEntry ? classEntry[1].color : '#CCCCCC';
      viewAnnos.push({
        id: cpnt.name || `cpnt_${index}`,
        x: cpnt.l,
        y: cpnt.t,
        width: cpnt.r - cpnt.l,
        height: cpnt.b - cpnt.t,
        category: cpnt.type,
        color: color,
        sourceLineWidth: 2,
      } as ViewBoxAnnotation);
    });

    // 从 segments 创建 Line 视图
    const keyPointMap = new Map(apiData.key_points?.map(p => [p.id, p]));
    apiData.segments?.forEach((seg, index) => {
      const src = keyPointMap.get(seg.src_key_point_id);
      const dst = keyPointMap.get(seg.dst_key_point_id);
      if (src && dst) {
        const category = src.net || 'unknown_net';
        const color = mask_categoryColors[category] || '#CCCCCC';
        viewAnnos.push({
          id: `seg_${seg.src_key_point_id}_${seg.dst_key_point_id}_${index}`,
          points: [{ x: src.x, y: src.y }, { x: dst.x, y: dst.y }],
          category, color, thickness: mask_currentLineWidth,
        } as ViewDiagonalAnnotation);
      }
    });
    return viewAnnos;
  }, [currentJsonContent, box_classMap, mask_categoryColors, mask_currentLineWidth]);

  // 4. 其他派生数据
  const yoloDataMap = useMemo(() => {
    return new Map(box_parsedYoloData.map(item => [item.name, item]));
  }, [box_parsedYoloData]);

  const netlistScsContent = useMemo(() => parseJsonContent(currentJsonContent)?.netlist_scs || null, [currentJsonContent]);
  const netlistCdlContent = useMemo(() => parseJsonContent(currentJsonContent)?.netlist_cdl || null, [currentJsonContent]);

  const hasWorkspace = imageKeys.length > 0;
  const currentImageKey = hasWorkspace ? imageKeys[currentIndex] : null;
  const currentNodeName = currentImageKey ? getBaseName(currentImageKey) : null;
  const disabledUI = isAppBusy;

  const currentUndoStackSize = (operationHistory[currentIndex] || []).length;
  const currentRedoStackSize = (redoHistory[currentIndex] || []).length;



  // ===================================================================
  // Effects
  // ===================================================================

  // Language change effect
  useEffect(() => {
    const handleLangChange = (event: Event) => {
      const customEvent = event as CustomEvent<{ language: string }>;
      setCurrentLang(customEvent.detail.language);
    };
    window.addEventListener('languageChange', handleLangChange);
    return () => window.removeEventListener('languageChange', handleLangChange);
  }, []);

  // === 在 Annotation 组件内部增加新代码 ===

  // --- Effect to handle unsaved changes before page unload ---
  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      // 这个effect的目的是在用户关闭页面前，尽最大努力完成一次保存。
      // 它不需要弹出“您有未保存的更改”的对话框，因为我们会在后台自动保存。
      // 但是，在某些浏览器中，如果没有任何阻止行为，异步操作可能不会完成。
      // 所以我们只在有潜在修改时（currentImageKey存在）执行逻辑。
      if (currentImageKey && currentJsonContent) {
        // 注意：这是一个同步事件处理器，不能使用 async/await。
        // 我们在这里无法可靠地进行异步的IndexedDB写入。
        // 现代浏览器通常会阻止或忽略这里的长时间操作。
        // 一个更简单的策略是定期自动保存。

        // 更好的方案：转为定时自动保存
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [currentImageKey, currentJsonContent]);

  // === 更好的方案：实现定时自动保存 ===
  useEffect(() => {
    let autoSaveInterval: NodeJS.Timeout;

    if (currentImageKey && currentJsonContent) {
      autoSaveInterval = setInterval(() => {
        // quietly save in the background
        console.log(`[AutoSave] Saving data for ${currentImageKey}...`);
        workspaceService.updateJsonForImage(currentImageKey, currentJsonContent)
          .catch(err => console.error('[AutoSave] Failed:', err));
      }, 30000); // 每 30 秒保存一次
    }

    return () => {
      if (autoSaveInterval) {
        clearInterval(autoSaveInterval);
      }
    };
  }, [currentImageKey, currentJsonContent]);


  // Main data loading effect on index change
  useEffect(() => {
    if (!hasWorkspace || currentIndex < 0) {
      // 只需重置单一事实来源，其他派生状态会自动清空
      setCurrentJsonContent(null);
      setCurrentImageDetails(null);
      return;
    }

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    loadDataForIndex(currentIndex, controller.signal);

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentIndex, hasWorkspace]);

  const getDiagonalParameters = (points: [Point, Point]) => {
    const dx = points[1].x - points[0].x;
    const dy = points[1].y - points[0].y;
    return { angleRad: Math.atan2(dy, dx), length: Math.sqrt(dx * dx + dy * dy), centerX: (points[0].x + points[1].x) / 2, centerY: (points[0].y + points[1].y) / 2, };
  };

  const renderDiagonal = useCallback((diag: ViewDiagonalAnnotation, ctx: CanvasRenderingContext2D, isPreview = false, isSelected = false) => {
    const { angleRad, length, centerX, centerY } = getDiagonalParameters(diag.points); if (length === 0) return;
    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.rotate(angleRad);
    const color = isSelected ? '#4096ff' : diag.color;
    ctx.globalAlpha = isSelected ? 1.0 : 0.8;
    ctx.fillStyle = color;
    ctx.strokeStyle = isSelected ? "#0958d9" : "rgba(0,0,0,0.6)";
    if (isPreview) {
      ctx.setLineDash([8, 4]); ctx.lineWidth = 2;
    } else {
      ctx.lineWidth = isSelected ? 3 : 1;
    }
    ctx.beginPath();
    ctx.rect(-length / 2, -diag.thickness / 2, length, diag.thickness);
    ctx.fill(); ctx.stroke();
    ctx.restore();
    if (isSelected) {
      ctx.save();
      ctx.fillStyle = '#0958d9'; ctx.strokeStyle = 'white'; ctx.lineWidth = 2;
      [diag.points[0], diag.points[1]].forEach(p => {
        ctx.beginPath();
        ctx.arc(p.x, p.y, DIAGONAL_HANDLE_SIZE / 2, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
      });
      ctx.restore();
    }
    if (!isPreview && mask_showCategoryInBox) {
      ctx.save();
      ctx.fillStyle = "#262626"; ctx.font = "bold 12px Arial";
      ctx.textAlign = "center"; ctx.textBaseline = "bottom";
      ctx.fillText(diag.category, centerX, centerY - diag.thickness / 2 - 5);
      ctx.restore();
    }
  }, [mask_showCategoryInBox]);

  const getResizeHandles_Mask = (box: ViewBoxAnnotation): { [key in BoxResizeHandle]?: { x: number, y: number, size: number, cursor: string } } => {
    const s = RESIZE_HANDLE_SIZE; const { x, y, width, height } = box;
    return { topLeft: { x: x - s / 2, y: y - s / 2, size: s, cursor: 'nwse-resize' }, top: { x: x + width / 2 - s / 2, y: y - s / 2, size: s, cursor: 'ns-resize' }, topRight: { x: x + width - s / 2, y: y - s / 2, size: s, cursor: 'nesw-resize' }, left: { x: x - s / 2, y: y + height / 2 - s / 2, size: s, cursor: 'ew-resize' }, right: { x: x + width - s / 2, y: y + height / 2 - s / 2, size: s, cursor: 'ew-resize' }, bottomLeft: { x: x - s / 2, y: y + height - s / 2, size: s, cursor: 'nesw-resize' }, bottom: { x: x + width / 2 - s / 2, y: y + height - s / 2, size: s, cursor: 'ns-resize' }, bottomRight: { x: x + width - s / 2, y: y + height - s / 2, size: s, cursor: 'nwse-resize' }, };
  };

  // MASK Rendering
  const getResizeHandles_Box = (box: { x: number, y: number, width: number, height: number }): { [key in BoxResizeHandle]: { x: number, y: number, size: number } } => {
    const s = RESIZE_HANDLE_SIZE; const { x, y, width, height } = box;
    return { topLeft: { x: x - s / 2, y: y - s / 2, size: s }, top: { x: x + width / 2 - s / 2, y: y - s / 2, size: s }, topRight: { x: x + width - s / 2, y: y - s / 2, size: s }, left: { x: x - s / 2, y: y + height / 2 - s / 2, size: s }, right: { x: x + width - s / 2, y: y + height / 2 - s / 2, size: s }, bottomLeft: { x: x - s / 2, y: y + height - s / 2, size: s }, bottom: { x: x + width / 2 - s / 2, y: y + height - s / 2, size: s }, bottomRight: { x: x + width - s / 2, y: y + height - s / 2, size: s }, };
  };

// === 替换函数: redrawCanvas() ===
  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current; if (!canvas) return;
    const ctx = canvas.getContext('2d'); if (!ctx) return;

    if (currentImageDetails && currentImageDetails.element) {
      const img = currentImageDetails.element;
      canvas.width = img.width; canvas.height = img.height;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);

      // --- UNIFIED RENDERING ---

      // 1. Render all committed annotations (from localAnnotations, which is derived from JSON)
      localAnnotations.forEach((anno) => {
        // Don't draw the object that is currently being previewed
        if (previewAnnotation && anno.id === previewAnnotation.id) return;

        if ('points' in anno) {
          renderDiagonal(anno, ctx, false, anno.id === mask_selectedAnnotationId);
        } else {
          // You might need a renderRectangle function here if you display boxes from localAnnotations too
        }
      });

      // Render boxes from YOLO data (this can be merged with localAnnotations rendering if IDs are stable)
      box_parsedYoloData.forEach(item => {
        if (previewAnnotation && item.name === previewAnnotation.id) return;
        const { name, classIdx, x: relX, y: relY, w: relW, h: relH } = item;
        const absW = relW * canvas.width; const absH = relH * canvas.height;
        const absLeft = (relX - relW / 2) * canvas.width; const absTop = (relY - relH / 2) * canvas.height;
        const isSelected = box_selectedBoxName === name;
        const color = box_classMap[classIdx]?.color || '#808080';
        ctx.beginPath();
        ctx.strokeStyle = isSelected ? '#0958d9' : color;
        ctx.lineWidth = isSelected ? 3 : 2;
        ctx.rect(absLeft, absTop, absW, absH); ctx.stroke();
        if (isSelected) {
          const handles = getResizeHandles_Box({ x: absLeft, y: absTop, width: absW, height: absH });
          ctx.fillStyle = '#0958d9';
          Object.values(handles).forEach(handle => ctx.fillRect(handle.x, handle.y, handle.size, handle.size));
        }
      });

      // 2. Render staining/coloring layer
      const parsedStainJson = parseJsonContent(currentJsonContent);
      if (parsedStainJson.local) {
        Object.values(parsedStainJson.local).forEach(typeDict => {
          if (typeDict && typeof typeDict === 'object') {
            Object.entries(typeDict).forEach(([name, boxNamesArray]) => {
              const color = box_kgComponentMap[name]?.color; if (!color || !Array.isArray(boxNamesArray)) return;
              boxNamesArray.forEach(boxName => {
                const yoloEntry = yoloDataMap.get(boxName);
                if (!yoloEntry) return;
                const { x: relX, y: relY, w: relW, h: relH } = yoloEntry;
                const absW = relW * canvas.width; const absH = relH * canvas.height;
                const absX = (relX * canvas.width) - absW / 2; const absY = (relY * canvas.height) - absH / 2;
                ctx.fillStyle = color; ctx.globalAlpha = 0.35;
                ctx.fillRect(absX, absY, absW, absH); ctx.globalAlpha = 1.0;
              });
            });
          }
        });
      }

      // 3. Render the live preview annotation on top
      if (previewAnnotation) {
        const isPreviewingDrawing = isDrawing;
        if ('points' in previewAnnotation) {
          renderDiagonal(previewAnnotation, ctx, isPreviewingDrawing, true);
        } else {
          ctx.save();
          ctx.globalAlpha = 0.7;
          if (isPreviewingDrawing) {
            ctx.setLineDash([8, 4]);
          }
          ctx.strokeStyle = "#4096ff";
          ctx.lineWidth = 2;
          ctx.strokeRect(previewAnnotation.x, previewAnnotation.y, previewAnnotation.width, previewAnnotation.height);
          ctx.restore();
        }
      }

      // 4. Render region selection box
      if (regionSelectBox) {
        ctx.fillStyle = 'rgba(64, 150, 255, 0.3)'; ctx.strokeStyle = 'rgba(64, 150, 255, 0.8)'; ctx.lineWidth = 1;
        const x = Math.min(regionSelectBox.start.x, regionSelectBox.end.x);
        const y = Math.min(regionSelectBox.start.y, regionSelectBox.end.y);
        const w = Math.abs(regionSelectBox.start.x - regionSelectBox.end.x);
        const h = Math.abs(regionSelectBox.start.y - regionSelectBox.end.y);
        ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h);
      }
    } else if (!isTransitioning) {
      const parent = canvas.parentElement;
      if (!parent) return;
      const { offsetWidth, offsetHeight } = parent;
      canvas.width = offsetWidth > 0 ? offsetWidth : 800; canvas.height = offsetHeight > 0 ? offsetHeight : 600;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#F0F5FF"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.font = "bold 20px Arial"; ctx.fillStyle = "#0D1A2E"; ctx.textAlign = "center";
      ctx.fillText(t.noImages, canvas.width / 2, canvas.height / 2);
    }
  }, [currentImageDetails, localAnnotations, mask_selectedAnnotationId, t.noImages, renderDiagonal, regionSelectBox, isTransitioning, box_parsedYoloData, currentJsonContent, box_selectedBoxName, box_classMap, box_kgComponentMap, yoloDataMap, previewAnnotation, isDrawing]);

  useEffect(() => {
    redrawCanvas();
  }, [redrawCanvas]);

  // Window resize effect
  useEffect(() => {
    const handleResize = () => redrawCanvas();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [redrawCanvas]);

  // Inspector/Explorer resize effect
  useEffect(() => {
    const handleMouseMove = (e: globalThis.MouseEvent) => {
      if (!isResizingInspector && !isResizingExplorer) return;
      if (isResizingInspector) {
        const newWidth = window.innerWidth - e.clientX;
        if (newWidth > 200 && newWidth < 800) setInspectorWidth(newWidth);
      }
      if (isResizingExplorer) {
        const newWidth = e.clientX - 60; // 60 is the tool sider width
        if (newWidth > 150 && newWidth < 600) setExplorerWidth(newWidth);
      }
    };
    const handleMouseUp = () => {
      setIsResizingInspector(false);
      setIsResizingExplorer(false);
    };
    if (isResizingInspector || isResizingExplorer) {
      document.body.style.userSelect = 'none';
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizingInspector, isResizingExplorer]);

  // Magnifier dragging effect
  useEffect(() => {
    const handleGlobalMouseMove = (e: globalThis.MouseEvent) => {
      if (draggingState?.type === 'magnifier-drag' && draggingState.offset) {
        setMagnifierPos({ x: e.clientX - draggingState.offset.x, y: e.clientY - draggingState.offset.y });
      }
    };
    const handleGlobalMouseUp = () => {
      if (draggingState?.type === 'magnifier-drag') {
        setDraggingState(null);
      }
    };
    if (draggingState?.type === 'magnifier-drag') {
      window.addEventListener('mousemove', handleGlobalMouseMove);
      window.addEventListener('mouseup', handleGlobalMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleGlobalMouseMove);
      window.removeEventListener('mouseup', handleGlobalMouseUp);
    };
  }, [draggingState]);

  const drawMagnifier = useCallback(() => {
    if (!isMagnifierVisible || !isMouseOnCanvas) return;
    const mainCanvas = canvasRef.current;
    const magCanvas = magnifierCanvasRef.current;
    if (!mainCanvas || !magCanvas) return;
    const magCtx = magCanvas.getContext('2d');
    if (!magCtx) return;
    magCtx.clearRect(0, 0, MAGNIFIER_SIZE, MAGNIFIER_SIZE);
    magCtx.imageSmoothingEnabled = false;
    const sx = canvasMousePos.x - (MAGNIFIER_SIZE / MAGNIFIER_ZOOM / 2);
    const sy = canvasMousePos.y - (MAGNIFIER_SIZE / MAGNIFIER_ZOOM / 2);
    const sWidth = MAGNIFIER_SIZE / MAGNIFIER_ZOOM;
    const sHeight = MAGNIFIER_SIZE / MAGNIFIER_ZOOM;
    magCtx.drawImage(mainCanvas, sx, sy, sWidth, sHeight, 0, 0, MAGNIFIER_SIZE, MAGNIFIER_SIZE);
    magCtx.strokeStyle = 'red'; magCtx.lineWidth = 1;
    magCtx.beginPath();
    magCtx.moveTo(MAGNIFIER_SIZE / 2, 0); magCtx.lineTo(MAGNIFIER_SIZE / 2, MAGNIFIER_SIZE);
    magCtx.moveTo(0, MAGNIFIER_SIZE / 2); magCtx.lineTo(MAGNIFIER_SIZE, MAGNIFIER_SIZE / 2);
    magCtx.stroke();
  }, [isMagnifierVisible, isMouseOnCanvas, canvasMousePos]);

  // Magnifier drawing effect
  useEffect(() => {
    drawMagnifier();
  }, [canvasMousePos, drawMagnifier]);

  // KG Sync effect for Box mode
  useEffect(() => {
    if (activeMode !== 'box') return;
    const fetchNodeData = async () => {
      if (!currentNodeName) return;
      setIsKgSyncing(true);
      setKgFeedback({ type: 'info', message: t.kgSyncing, timestamp: new Date().toLocaleTimeString() });
      try {
        const res = await findNode({ name: currentNodeName });
        if (res && res.data) {
          const props = objectToProperties(res.data.properties);
          setKgNodeProps(props);
          kgForm.setFieldsValue({ properties: props });
          setKgFeedback({ type: 'success', message: t.kgNodeFound, data: res.data, timestamp: new Date().toLocaleTimeString() });
          setIsNodeKnownToExist(true);
        } else {
          setKgNodeProps([]);
          kgForm.setFieldsValue({ properties: [] });
          setKgFeedback({ type: 'warning', message: t.kgNodeNotFound, timestamp: new Date().toLocaleTimeString() });
          setIsNodeKnownToExist(false);
        }
      } catch (e: any) {
        setKgFeedback({ type: 'error', message: `${t.kgSyncFail}: ${e.message}`, timestamp: new Date().toLocaleTimeString() });
        setIsNodeKnownToExist(false);
      } finally {
        setIsKgSyncing(false);
        setIsKgDirty(false);
      }
    };
    fetchNodeData();
  }, [currentNodeName, t, kgForm, activeMode]);

  // Default category selection for Mask mode
  useEffect(() => {
    if (activeMode === 'mask' && mask_categories.length > 0 && (!mask_currentCategory || !mask_categories.includes(mask_currentCategory))) {
      setMask_currentCategory(mask_categories[0]);
    } else if (activeMode === 'mask' && mask_categories.length === 0 && mask_currentCategory !== "") {
      setMask_currentCategory("");
    }
  }, [mask_categories, mask_currentCategory, activeMode]);

  // --- Data & Navigation Functions ---



// === 替换函数: loadDataForIndex() in Annotation/index.tsx ===
  const loadDataForIndex = useCallback(async (index: number, signal: AbortSignal) => {
    setIsTransitioning(true);
    setAppBusy(true);
    // 重置所有与上一张图片相关的状态
    setCurrentJsonContent(null);
    setCurrentImageDetails(null);
    setMask_selectedAnnotationId(null);
    setBox_selectedBoxName(null);

    try {
      const imageKey = imageKeys[index];
      if (!imageKey) throw new Error("Invalid image index");

      // 1. 从数据库加载核心数据：图片文件和JSON内容
      const sourceData = await workspaceService.loadDataForImage(imageKey);
      if (signal.aborted) return;

      const imageElement = await preloadImage(sourceData.pngFile, signal);
      if (signal.aborted) return;

      const details: ImageDetails = {
        name: imageKey,
        element: imageElement,
        width: imageElement.width,
        height: imageElement.height,
        originalFile: sourceData.pngFile,
      };
      setCurrentImageDetails(details);

      // 2. 设置核心状态：currentJsonContent
      // 优先使用内存中的“脏”数据，否则使用从数据库加载的数据
      const jsonStrSource = box_dirtyJson[imageKey] ?? sourceData.jsonContent ?? '{}';
      setCurrentJsonContent(jsonStrSource);

      // 3. 所有其他视图模型 (localAnnotations, currentYoloContent, etc.) 将通过 useMemo 自动更新
      // 无需再手动设置它们

    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        console.log(`[Bedrock] Data loading for index ${index} was aborted.`);
      } else {
        console.error("Error loading data:", error);
        message.error("加载文件数据时出错");
      }
    } finally {
      if (!signal.aborted) {
        setIsTransitioning(false);
        setAppBusy(false);
      }
    }
  }, [imageKeys, box_dirtyJson, setAppBusy]);
  const flushKgChanges = useCallback(async () => {
    if (!isKgDirty || !currentNodeName) return;

    setIsKgSyncing(true);
    setKgFeedback({type: 'info', message: t.kgSaving, timestamp: new Date().toLocaleTimeString()});
    try {
      const properties = propertiesToObject(kgNodeProps);
      if (isNodeKnownToExist) {
        await updateNode({ name: currentNodeName, properties });
      } else if (kgNodeProps.length > 0) {
        const success = await createNode({ name: currentNodeName, properties });
        if (success) setIsNodeKnownToExist(true);
      }
      setIsKgDirty(false);
      setKgFeedback({type: 'success', message: t.kgSyncSuccess, timestamp: new Date().toLocaleTimeString()});
    } catch (e: any) {
      setKgFeedback({type: 'error', message: `${t.kgSyncFail}: ${e.message}`, timestamp: new Date().toLocaleTimeString()});
    } finally {
      setIsKgSyncing(false);
    }
  }, [isKgDirty, currentNodeName, kgNodeProps, isNodeKnownToExist, t]);

// === 替换函数: handleNavigation() in Annotation/index.tsx ===
  const handleNavigation = useCallback(async (offset: number) => {
    if (isAppBusy) return;
    const newIndex = currentIndex + offset;
    if (newIndex >= 0 && newIndex < imageKeys.length) {

      // 1. 在切换图片前，先保存对当前图片的所有更改
      if (currentImageKey && currentJsonContent) {
        setAppBusy(true); // 锁定UI防止用户在保存期间进行其他操作
        try {
          await workspaceService.updateJsonForImage(currentImageKey, currentJsonContent);
        } catch (error) {
          console.error(`Failed to save data for ${currentImageKey} before navigating away:`, error);
          message.error("保存当前文件更改失败，请稍后再试。");
          setAppBusy(false);
          return; // 如果保存失败，则中止导航
        }
        setAppBusy(false);
      }

      // 2. 保存KG（知识图谱）的更改
      await flushKgChanges();

      // 3. 将新的索引位置保存到数据库
      await workspaceService.saveLastIndex(newIndex);

      // 4. 更新React state以切换到新图片
      setCurrentIndex(newIndex);
    }
  }, [isAppBusy, currentIndex, imageKeys, currentImageKey, currentJsonContent, flushKgChanges, setCurrentIndex]);

// === 替换函数: handleNavigateToIndex() in Annotation/index.tsx ===
  const handleNavigateToIndex = useCallback(async (index: number) => {
    if (isAppBusy || currentIndex === index) return;
    if (index >= 0 && index < imageKeys.length) {

      // 1. 在切换图片前，先保存对当前图片的所有更改
      if (currentImageKey && currentJsonContent) {
        setAppBusy(true); // 锁定UI
        try {
          await workspaceService.updateJsonForImage(currentImageKey, currentJsonContent);
        } catch (error) {
          console.error(`Failed to save data for ${currentImageKey} before navigating away:`, error);
          message.error("保存当前文件更改失败，请稍后再试。");
          setAppBusy(false);
          return; // 保存失败则中止导航
        }
        setAppBusy(false);
      }

      // 2. 保存KG的更改
      await flushKgChanges();

      // 3. 将新的索引位置保存到数据库
      await workspaceService.saveLastIndex(index);

      // 4. 更新React state以切换到新图片
      setCurrentIndex(index);
    }
  }, [isAppBusy, currentIndex, imageKeys, currentImageKey, currentJsonContent, flushKgChanges, setCurrentIndex]);
  // --- Canvas & Drawing Functions ---

  const getScaledCoords = useCallback((e: MouseEvent | { clientX: number, clientY: number }): Point => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  }, []);


  // --- Canvas Event Handlers ---
  const getCanvasCursor = () => {
    if (isMagnifierVisible) return 'none';
    if (activeTool === 'delete') return 'delete-cursor';
    if (['rectangle', 'diagonal', 'region-delete', 'draw'].includes(activeTool)) return 'draw-cursor';
    if (activeTool === 'select') {
      if (activeMode === 'box') {
        if (draggingState?.type === 'move') return 'move';
        return getCursorForHandle_Box(box_hoveredHandle);
      } else {
        if (draggingState?.type === 'move') return 'move';
        return 'default';
      }
    }
    return 'default';
  }

  // --- Undo/Redo ---

  // --- Other Actions ---
  const handleAiAnnotation = async () => {
    if (!currentImageDetails || !currentImageKey) { message.warning(t.noImages); return; }
    if (isAppBusy) { message.warning("Application is busy, please wait."); return; }

    setIsAiAnnotating(true);
    setAppBusy(true);
    message.loading({ content: t.aiAnnotating, key: 'ai-annotation', duration: 0 });

    try {
      const formData = new FormData();
      formData.append('file', currentImageDetails.originalFile, currentImageDetails.originalFile.name);

      const response = await fetch('http://111.229.103.50:8199/process/', {
        method: 'POST',
        body: formData
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorDetail = `HTTP error! status: ${response.status}`;
        try {
          const errorJson = JSON.parse(errorText);
          errorDetail = errorJson.detail || errorText;
        } catch (e) { errorDetail = errorText || errorDetail; }
        throw new Error(errorDetail);
      }
      const apiResult: ApiResponse = await response.json();

      if (!apiResult || (!apiResult.cpnts || apiResult.cpnts.length === 0) && (!apiResult.key_points || apiResult.key_points.length === 0)) {
        message.info({ content: "AI did not return any valid annotations.", key: 'ai-annotation', duration: 3 });
        return;
      }

      // --- 统一的 AI 更新流程 ---
      pushHistory('ai_annotate', t.opAi);
      setCurrentJsonContent(stringifyJsonContent(apiResult));

      message.success({ content: t.operationSuccessful, key: 'ai-annotation', duration: 3 });
    } catch (error: any) {
      console.error("AI Annotation failed:", error);
      message.error({ content: `${t.aiFailed}: ${error.message}`, key: 'ai-annotation', duration: 5 });
    } finally {
      setIsAiAnnotating(false);
      setAppBusy(false);
    }
  };

  const handleExportClasses = () => {
    const exportObj: { [key: string]: string } = {};
    for (const key in box_classMap) {
      exportObj[key] = box_classMap[key].label;
    }
    const classText = `classes = ${JSON.stringify(exportObj, null, 4)}`;
    const blob = new Blob([classText], { type: 'text/plain;charset=utf-8' });

    saveAs(blob, 'classes.txt'); // 你需要引入 saveAs
    message.info("导出功能需要 'file-saver' 库。");
  };

  const handleImportClasses = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      try {
        const jsonStringMatch = text.match(/=\s*({[\s\S]*})/);
        if (!jsonStringMatch || !jsonStringMatch[1]) throw new Error("无效格式：找不到对象字面量 '{...}'。");

        const jsonString = jsonStringMatch[1];
        // 使用 new Function 来安全地解析一个可能不完全是标准 JSON 的对象字符串
        const parsedObject = new Function(`return ${jsonString}`)();

        if (typeof parsedObject !== 'object' || parsedObject === null) throw new Error("解析的内容不是有效的对象。");

        const newClassMap: { [key: number]: BoxClassInfo } = {};
        let hasEntries = false;
        for (const key in parsedObject) {
          if (Object.prototype.hasOwnProperty.call(parsedObject, key)) {
            const index = parseInt(key, 10);
            const label = parsedObject[key];
            if (!isNaN(index) && typeof label === 'string') {
              newClassMap[index] = { label, color: generateRandomColor() };
              hasEntries = true;
            }
          }
        }
        if (!hasEntries) throw new Error("在文件中未找到有效的类别条目。");

        setBox_classMap(newClassMap); // 注意这里是 setBox_classMap
        const firstKey = Object.keys(newClassMap)[0];
        setBox_currentClassIndex(firstKey ? parseInt(firstKey) : 0); // 注意这里是 setBox_currentClassIndex

        message.success(`成功导入 ${Object.keys(newClassMap).length} 个类别。`);
      } catch (error: any) {
        console.error("导入类别失败:", error);
        message.error(`导入类别失败: ${error.message}`);
      }
    };
    reader.readAsText(file);
    if (event.target) event.target.value = ''; // 清空 input 以便下次能选择同名文件
  };

  // ===================================================================
  // 新增的 KG 组件和类型导入/导出函数
  // ===================================================================
  const handleExportKgComponents = () => {
    const blob = new Blob([JSON.stringify(box_kgComponentMap, null, 2)], { type: 'application/json;charset=utf-8' });
    saveAs(blob, 'kg_components.json');
    message.success('组件列表导出成功。');
  };

  const handleImportKgComponents = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const text = e.target?.result as string;
        const parsed = JSON.parse(text);
        // 简单的验证，确保它是一个对象
        if (typeof parsed !== 'object' || parsed === null) {
          throw new Error("文件内容不是有效的 JSON 对象。");
        }
        // 你可以在这里添加更复杂的验证逻辑，比如检查每个组件是否都有 color 属性
        setBox_kgComponentMap(parsed);
        message.success(`成功导入 ${Object.keys(parsed).length} 个组件。`);
      } catch (error: any) {
        message.error(`导入组件失败: ${error.message}`);
      }
    };
    reader.readAsText(file);
    if (event.target) event.target.value = '';
  };

  const handleExportKgTypes = () => {
    const blob = new Blob([JSON.stringify(box_kgTypeMap, null, 2)], { type: 'application/json;charset=utf-8' });
    saveAs(blob, 'kg_types.json');
    message.success('类型列表导出成功。');
  };

  const handleImportKgTypes = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const text = e.target?.result as string;
        const parsed = JSON.parse(text);
        // 验证导入的是一个字符串数组
        if (!Array.isArray(parsed) || !parsed.every(item => typeof item === 'string')) {
          throw new Error("文件内容不是一个有效的字符串数组。");
        }
        setBox_kgTypeMap(parsed);
        message.success(`成功导入 ${parsed.length} 个类型。`);
      } catch (error: any) {
        message.error(`导入类型失败: ${error.message}`);
      }
    };
    reader.readAsText(file);
    if (event.target) event.target.value = '';
  };

  const propertiesToObject = (props: Property[] | undefined): { [key: string]: any } => {
    if (!props) return {};
    return props.reduce((acc, prop) => {
      if (prop && prop.key) { acc[prop.key] = prop.value; }
      return acc;
    }, {} as { [key: string]: any });
  };

  const objectToProperties = (obj: { [key: string]: any } | undefined): Property[] => {
    if (!obj) return [];
    return Object.entries(obj).map(([key, value]) => ({ key, value }));
  }

  // ===================================================================
  // MASK MODE SPECIFIC FUNCTIONS (_Mask)
  // ===================================================================

  const isPointInRect = (point: Point, rect: { x: number; y: number; width: number; height: number }): boolean => (point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height);

  const pushHistory = useCallback((opType: AnnotationOperation['type'], description: string) => {
    // 捕获操作前的状态
    const previousJsonContent = currentJsonContent;

    const operation: AnnotationOperation = {
      type: opType,
      description: description,
      previousJsonContent: previousJsonContent,
    };
    setOperationHistory(prev => ({ ...prev, [currentIndex]: [...(prev[currentIndex] || []), operation] }));
    // 任何新操作都会清空重做历史
    setRedoHistory(prev => ({ ...prev, [currentIndex]: [] }));
  }, [currentJsonContent, currentIndex]);

  const handleCanvasMouseMove = (e: MouseEvent<HTMLCanvasElement>) => {
    const mousePos = getScaledCoords(e);
    setCanvasMousePos(mousePos);

    // --- 预览逻辑 ---
    if (isDrawing) {
      if (activeTool === 'draw' || activeTool === 'rectangle') {
        setPreviewAnnotation({
          id: 'preview_box',
          x: Math.min(mouseDownCoords.x, mousePos.x),
          y: Math.min(mouseDownCoords.y, mousePos.y),
          width: Math.abs(mousePos.x - mouseDownCoords.x),
          height: Math.abs(mousePos.y - mouseDownCoords.y),
          category: box_classMap[box_currentClassIndex]?.label || '',
          color: box_classMap[box_currentClassIndex]?.color || '#CCCCCC',
          sourceLineWidth: 2
        } as ViewBoxAnnotation);
      } else if (activeTool === 'diagonal') {
        setPreviewAnnotation({
          id: 'preview_line',
          points: [mouseDownCoords, mousePos],
          category: mask_currentCategory,
          color: mask_categoryColors[mask_currentCategory] || '#CCCCCC',
          thickness: mask_currentLineWidth
        } as ViewDiagonalAnnotation);
      }
    }

    if (draggingState?.type === 'move' && previewAnnotation) {
      const dx = mousePos.x - draggingState.startMousePos.x;
      const dy = mousePos.y - draggingState.startMousePos.y;

      if ('points' in previewAnnotation) { // 移动线
        const pa = previewAnnotation as ViewDiagonalAnnotation;
        setPreviewAnnotation({
          ...pa,
          points: [
            { x: pa.points[0].x + dx, y: pa.points[0].y + dy },
            { x: pa.points[1].x + dx, y: pa.points[1].y + dy },
          ]
        });
      } else { // 移动框
        const pa = previewAnnotation as ViewBoxAnnotation;
        setPreviewAnnotation({
          ...pa,
          x: pa.x + dx,
          y: pa.y + dy,
        });
      }
      draggingState.startMousePos = mousePos; // 更新起点以实现平滑拖动
    }

    else if (draggingState?.type === 'region-select') {
      setRegionSelectBox({ start: draggingState.startMousePos, end: mousePos });
    }
  };

  const handleCanvasMouseUp = (e: MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;

    let operationMade = false;
    let operationDescription = "";
    let finalApiData: ApiResponse | null = null;
    const previousJsonContentForHistory = currentJsonContent; // 在所有修改前记录状态

    // --- 逻辑分支 1: 提交绘制操作 ---
    if (isDrawing && previewAnnotation) {
      const apiData = parseJsonContent(currentJsonContent);

      if ('width' in previewAnnotation && previewAnnotation.width > 2 && previewAnnotation.height > 2) {
        const classLabel = previewAnnotation.category;
        const existingCounters = (apiData.cpnts || [])
          .map(c => c.name)
          .filter(name => name?.startsWith(`${classLabel}_`))
          .map(name => parseInt(name!.substring(classLabel.length + 1), 10))
          .filter(num => !isNaN(num));
        const newCounter = existingCounters.length > 0 ? Math.max(...existingCounters) + 1 : 0;
        const uniqueName = `${classLabel}_${newCounter}`;

        const newComponent: ApiComponent = {
          name: uniqueName, type: classLabel,
          l: previewAnnotation.x, t: previewAnnotation.y,
          r: previewAnnotation.x + previewAnnotation.width, b: previewAnnotation.y + previewAnnotation.height
        };
        if (!apiData.cpnts) apiData.cpnts = [];
        apiData.cpnts.push(newComponent);
        finalApiData = apiData;
        operationDescription = t.opDrawBox.replace('%s', uniqueName);
        operationMade = true;
      }
      else if ('points' in previewAnnotation && Math.hypot(previewAnnotation.points[1].x - previewAnnotation.points[0].x, previewAnnotation.points[1].y - previewAnnotation.points[0].y) > 2) {
        const { key_points = [], segments = [] } = convertViewToApi([previewAnnotation]);
        if (!apiData.key_points) apiData.key_points = [];
        const maxId = apiData.key_points.reduce((max, p) => Math.max(max, p.id), -1);
        key_points.forEach((p, i) => p.id = maxId + 1 + i);
        if(segments[0]) {
          segments[0].src_key_point_id = key_points[0].id;
          segments[0].dst_key_point_id = key_points[1].id;
        }
        if (!apiData.segments) apiData.segments = [];
        apiData.key_points.push(...key_points);
        apiData.segments.push(...segments);
        finalApiData = apiData;
        operationDescription = t.opDrawLine.replace('%s', mask_currentCategory);
        operationMade = true;
      }
    }

    // --- 逻辑分支 2: 提交移动操作 ---
    else if (draggingState?.type === 'move' && previewAnnotation) {
      const apiData = parseJsonContent(currentJsonContent);
      if ('width' in previewAnnotation) {
        const boxToMove = apiData.cpnts?.find(c => c.name === previewAnnotation.id);
        if (boxToMove) {
          boxToMove.l = previewAnnotation.x;
          boxToMove.t = previewAnnotation.y;
          boxToMove.r = previewAnnotation.x + previewAnnotation.width;
          boxToMove.b = previewAnnotation.y + previewAnnotation.height;
          finalApiData = apiData;
          operationDescription = t.opMove;
          operationMade = true;
        }
      } else if ('points' in previewAnnotation) {
        const [_, srcId, dstId] = previewAnnotation.id.split('_').map(Number);
        const keyPointMap = new Map(apiData.key_points?.map(p => [p.id, p]));
        const srcPoint = keyPointMap.get(srcId);
        const dstPoint = keyPointMap.get(dstId);
        if (srcPoint && dstPoint) {
          srcPoint.x = previewAnnotation.points[0].x;
          srcPoint.y = previewAnnotation.points[0].y;
          dstPoint.x = previewAnnotation.points[1].x;
          dstPoint.y = previewAnnotation.points[1].y;
          finalApiData = apiData;
          operationDescription = t.opMove;
          operationMade = true;
        }
      }
    }

    // --- 逻辑分支 3: 提交区域删除操作 ---
    else if (draggingState?.type === 'region-select') {
      const upPos = getScaledCoords(e);
      const selRect = {
        x: Math.min(draggingState.startMousePos.x, upPos.x),
        y: Math.min(draggingState.startMousePos.y, upPos.y),
        width: Math.abs(upPos.x - draggingState.startMousePos.x),
        height: Math.abs(upPos.y - draggingState.startMousePos.y)
      };

      if (selRect.width > 2 || selRect.height > 2) {
        const apiData = parseJsonContent(currentJsonContent);
        let itemsDeleted = 0;

        // 删除框
        if (apiData.cpnts) {
          const originalCount = apiData.cpnts.length;
          apiData.cpnts = apiData.cpnts.filter(cpnt => {
            const boxRect = { x: cpnt.l, y: cpnt.t, width: cpnt.r - cpnt.l, height: cpnt.b - cpnt.t };
            const intersects = !(boxRect.x > selRect.x + selRect.width || boxRect.x + boxRect.width < selRect.x || boxRect.y > selRect.y + selRect.height || boxRect.y + boxRect.height < selRect.y);
            const contains = boxRect.x >= selRect.x && boxRect.y >= selRect.y && boxRect.x + boxRect.width <= selRect.x + selRect.width && boxRect.y + boxRect.height <= selRect.y + selRect.height;
            return !((regionDeleteMode === 'contain' && contains) || (regionDeleteMode === 'intersect' && intersects));
          });
          itemsDeleted += (originalCount - apiData.cpnts.length);
        }

        // 删除线
        if (apiData.key_points && apiData.segments) {
          const keyPointMap = new Map(apiData.key_points.map(p => [p.id, p]));
          const originalSegmentsCount = apiData.segments.length;
          apiData.segments = apiData.segments.filter(seg => {
            const src = keyPointMap.get(seg.src_key_point_id);
            const dst = keyPointMap.get(seg.dst_key_point_id);
            if (!src || !dst) return true; // 保留无效线段

            const lineRect = {
              x: Math.min(src.x, dst.x), y: Math.min(src.y, dst.y),
              width: Math.abs(src.x - dst.x), height: Math.abs(src.y - dst.y)
            };
            const intersects = !(lineRect.x > selRect.x + selRect.width || lineRect.x + lineRect.width < selRect.x || lineRect.y > selRect.y + selRect.height || lineRect.y + lineRect.height < selRect.y);
            const contains = lineRect.x >= selRect.x && lineRect.y >= selRect.y && lineRect.x + lineRect.width <= selRect.x + selRect.width && lineRect.y + lineRect.height <= selRect.y + selRect.height;
            return !((regionDeleteMode === 'contain' && contains) || (regionDeleteMode === 'intersect' && intersects));
          });
          itemsDeleted += (originalSegmentsCount - apiData.segments.length);
          // 这里同样简化处理，不删除孤立的关键点
        }

        if (itemsDeleted > 0) {
          finalApiData = apiData;
          operationMade = true;
          operationDescription = `${t.regionDelete} (${itemsDeleted})`;
          message.success(`删除了 ${itemsDeleted} 个标注。`);
        }
      }
    }

    // --- 统一的提交和历史记录 ---
    if (operationMade) {
      let opType: AnnotationOperation['type'] = 'draw'; // Default
      if (draggingState?.type === 'move') opType = 'move';
      if (draggingState?.type === 'region-select') opType = 'delete';

      const operation: AnnotationOperation = {
        type: opType,
        description: operationDescription,
        previousJsonContent: previousJsonContentForHistory,
      };
      setOperationHistory(prev => ({ ...prev, [currentIndex]: [...(prev[currentIndex] || []), operation] }));
      setRedoHistory(prev => ({ ...prev, [currentIndex]: [] }));

      if (finalApiData) {
        setCurrentJsonContent(stringifyJsonContent(finalApiData));
      }
    }

    // --- 清理所有临时状态 ---
    setIsDrawing(false);
    setDraggingState(null);
    setRegionSelectBox(null);
    setPreviewAnnotation(null);
    redrawCanvas();
  };

  const handleCanvasMouseDown = (e: MouseEvent<HTMLCanvasElement>) => {
    if (!currentImageDetails || !canvasRef.current || e.button !== 0) return;
    const mousePos = getScaledCoords(e);
    const canvas = canvasRef.current;

    // 1. 设置预览/绘图状态
    if (['draw', 'diagonal', 'rectangle'].includes(activeTool)) {
      setIsDrawing(true);
      setMouseDownCoords(mousePos);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        setCanvasImageData(ctx.getImageData(0, 0, canvas.width, canvas.height));
      }
    }

    // 2. 根据工具类型处理点击事件
    switch (activeTool) {
      case 'select': {
        const apiData = parseJsonContent(currentJsonContent);

        // 优先查找点击的框
        const clickedBox = (apiData.cpnts || []).slice().reverse().find(cpnt =>
          isPointInRect(mousePos, { x: cpnt.l, y: cpnt.t, width: cpnt.r - cpnt.l, height: cpnt.b - cpnt.t })
        );

        if (clickedBox) {
          const clickedBoxName = clickedBox.name!;
          setMask_selectedAnnotationId(null);
          setBox_selectedBoxName(clickedBoxName);

          const classEntry = Object.entries(box_classMap).find(([_, info]) => info.label === clickedBox.type);
          const color = classEntry ? classEntry[1].color : '#CCCCCC';

          setPreviewAnnotation({
            id: clickedBoxName,
            x: clickedBox.l, y: clickedBox.t,
            width: clickedBox.r - clickedBox.l, height: clickedBox.b - clickedBox.t,
            category: clickedBox.type, color, sourceLineWidth: 2
          } as ViewBoxAnnotation);

          setDraggingState({ type: 'move', startMousePos: mousePos, targetId: clickedBoxName });
          break; // 找到框后就结束
        }

        // 如果没有点中框，则检查是否点中线
        const clickedLine = [...localAnnotations].reverse().find(anno => {
          if (!('points' in anno)) return false;
          const { angleRad, length, centerX, centerY } = getDiagonalParameters(anno.points);
          const tMousePos = { x: mousePos.x - centerX, y: mousePos.y - centerY };
          const rMousePos = { x: tMousePos.x * Math.cos(-angleRad) - tMousePos.y * Math.sin(-angleRad), y: tMousePos.x * Math.sin(-angleRad) + tMousePos.y * Math.cos(-angleRad) };
          return Math.abs(rMousePos.x) <= length / 2 && Math.abs(rMousePos.y) <= (anno.thickness / 2 + 5);
        });

        if (clickedLine) {
          setBox_selectedBoxName(null);
          setMask_selectedAnnotationId(clickedLine.id);
          setPreviewAnnotation(clickedLine); // 将线放入预览状态
          setDraggingState({ type: 'move', startMousePos: mousePos, targetId: clickedLine.id });
        } else {
          // 如果什么都没点中，则取消所有选择
          setMask_selectedAnnotationId(null);
          setBox_selectedBoxName(null);
          setPreviewAnnotation(null);
        }
        break;
      }

      case 'stain': {
        if (!box_selectedJsonName || !box_selectedJsonType) return;
        const boxToStain = box_parsedYoloData.find(item => {
          const absLeft = (item.x - item.w / 2) * canvas.width;
          const absTop = (item.y - item.h / 2) * canvas.height;
          return isPointInRect(mousePos, {x: absLeft, y: absTop, width: item.w * canvas.width, height: item.h * canvas.height});
        });
        if (boxToStain) {
          const apiData = parseJsonContent(currentJsonContent);
          if (!apiData.local) apiData.local = {};
          if (!apiData.local[box_selectedJsonType]) apiData.local[box_selectedJsonType] = {};

          const nameSet = new Set(apiData.local[box_selectedJsonType][box_selectedJsonName] || []);
          if (nameSet.has(boxToStain.name)) {
            nameSet.delete(boxToStain.name);
          } else {
            nameSet.add(boxToStain.name);
          }
          apiData.local[box_selectedJsonType][box_selectedJsonName] = Array.from(nameSet);

          pushHistory('stain', t.opStain.replace('%s', boxToStain.name));
          setCurrentJsonContent(stringifyJsonContent(apiData));
        }
        break;
      }

      case 'region-delete':
        setDraggingState({ type: 'region-select', startMousePos: mousePos });
        break;
    }
  };

  const handleCanvasClick = (e: MouseEvent<HTMLCanvasElement>) => {
    if (!currentImageDetails || draggingState || e.button !== 0) return;
    const clickPos = getScaledCoords(e);

    if (activeTool === 'delete') {
      const apiData = parseJsonContent(currentJsonContent);
      let modificationMade = false;
      let deletedItemName = '';

      // 1. 优先尝试删除框 (Box)
      // 从后往前遍历，以优先选中顶层的框
      const boxToDeleteIndex = (apiData.cpnts || []).slice().reverse().findIndex(cpnt =>
        isPointInRect(clickPos, { x: cpnt.l, y: cpnt.t, width: cpnt.r - cpnt.l, height: cpnt.b - cpnt.t })
      );

      if (boxToDeleteIndex > -1) {
        const reversedIndex = (apiData.cpnts!.length - 1) - boxToDeleteIndex;
        const boxToDelete = apiData.cpnts![reversedIndex];
        deletedItemName = boxToDelete.name || '一个框';
        apiData.cpnts!.splice(reversedIndex, 1);
        modificationMade = true;
      }
      // 2. 如果没删除框，再尝试删除线 (Line)
      else if (apiData.key_points && apiData.segments) {
        const keyPointMap = new Map(apiData.key_points.map(p => [p.id, p]));

        const segmentToDeleteIndex = (apiData.segments || []).slice().reverse().findIndex(seg => {
          const src = keyPointMap.get(seg.src_key_point_id);
          const dst = keyPointMap.get(seg.dst_key_point_id);
          if (!src || !dst) return false;

          const { angleRad, length, centerX, centerY } = getDiagonalParameters([src, dst]);
          const tMousePos = { x: clickPos.x - centerX, y: clickPos.y - centerY };
          const rMousePos = { x: tMousePos.x * Math.cos(-angleRad) - tMousePos.y * Math.sin(-angleRad), y: tMousePos.x * Math.sin(-angleRad) + tMousePos.y * Math.cos(-angleRad) };
          // 为了更容易点击，增加一个点击容差
          const clickTolerance = 5;
          return Math.abs(rMousePos.x) <= length / 2 && Math.abs(rMousePos.y) <= (mask_currentLineWidth / 2 + clickTolerance) ;
        });

        if (segmentToDeleteIndex > -1) {
          const reversedIndex = (apiData.segments.length - 1) - segmentToDeleteIndex;
          const deletedSeg = apiData.segments[reversedIndex];
          const netName = keyPointMap.get(deletedSeg.src_key_point_id)?.net;

          apiData.segments.splice(reversedIndex, 1);
          // 简化处理：暂时不删除孤立的关键点（key_points），这通常是安全的。

          deletedItemName = `一条线 (${netName || '未知'})`;
          modificationMade = true;
        }
      }

      // 3. 如果有修改，则更新状态并记录历史
      if (modificationMade) {
        pushHistory('delete', `${t.opDelete}: ${deletedItemName}`);
        setCurrentJsonContent(stringifyJsonContent(apiData));
        message.success(`"${deletedItemName}" 已删除`);
      }
    }
  };

  const handleClearAnnotations_Mask = () => {
    if (!currentImageDetails) return;
    const apiData = parseJsonContent(currentJsonContent);
    if ((apiData.segments?.length || 0) === 0) return;

    pushHistory('clear', t.opClear);

    apiData.key_points = (apiData.key_points || []).filter(kpt => !kpt.net); // Keep non-net points if any
    apiData.segments = [];
    setCurrentJsonContent(stringifyJsonContent(apiData));
    setMask_selectedAnnotationId(null);
    message.success(t.clearAnnotationsButton + ' ' + t.operationSuccessful);
  };

  // ===================================================================
  // BOX MODE SPECIFIC FUNCTIONS (_Box)
  // ===================================================================

  const getCursorForHandle_Box = (handle: BoxResizeHandle | null): string => {
    if (!handle) return 'default';
    if (handle === 'topLeft' || handle === 'bottomRight') return 'nwse-resize';
    if (handle === 'topRight' || handle === 'bottomLeft') return 'nesw-resize';
    if (handle === 'top' || handle === 'bottom') return 'ns-resize';
    if (handle === 'left' || handle === 'right') return 'ew-resize';
    return 'default';
  }

  const handleDeleteAnnotationByName_Box = useCallback((boxNameToDelete: string) => {
    if (!boxNameToDelete) return;

    const apiData = parseJsonContent(currentJsonContent);
    if (!apiData.cpnts) return;

    const originalCount = apiData.cpnts.length;
    apiData.cpnts = apiData.cpnts.filter(c => c.name !== boxNameToDelete);

    if (apiData.cpnts.length < originalCount) {
      // 同时清理 local 字典中对该框的引用
      if (apiData.local) {
        Object.keys(apiData.local).forEach(typeKey => {
          Object.keys(apiData.local![typeKey]).forEach(nameKey => {
            apiData.local![typeKey][nameKey] = apiData.local![typeKey][nameKey].filter(bName => bName !== boxNameToDelete);
          });
        });
      }

      pushHistory('delete', `删除框: ${boxNameToDelete}`);
      setCurrentJsonContent(stringifyJsonContent(apiData));

      if (box_selectedBoxName === boxNameToDelete) {
        setBox_selectedBoxName(null);
      }
      message.success(`标注 '${boxNameToDelete}' 已删除`);
    }

  }, [currentJsonContent, box_selectedBoxName, pushHistory]);

  const performUndo = useCallback(() => {
    const history = operationHistory[currentIndex] || [];
    if (history.length === 0) {
      message.info(t.noUndoOperations);
      return;
    }

    const lastOp = history[history.length - 1];

    // 为重做操作准备：它需要知道撤销前的状态 (即当前状态)
    const redoOp = {
      ...lastOp,
      currentJsonContent: currentJsonContent, // 保存当前状态，以便重做
    };
    setRedoHistory(prev => ({ ...prev, [currentIndex]: [redoOp, ...(prev[currentIndex] || [])] }));

    // 执行撤销：简单地恢复到操作前的JSON状态
    setCurrentJsonContent(lastOp.previousJsonContent);

    // 从操作历史中移除该操作
    setOperationHistory(prev => ({ ...prev, [currentIndex]: history.slice(0, -1) }));

    message.success(`${t.undo}: ${lastOp.description}`);

  }, [currentIndex, operationHistory, currentJsonContent, t, setOperationHistory, setRedoHistory]);

  const performRedo = useCallback(() => {
    const history = redoHistory[currentIndex] || [];
    if (history.length === 0) {
      message.info(t.noRedoOperations);
      return;
    }

    const opToRedo = history[0];

    // 将重做操作添加回主历史记录
    // 注意：重做操作的 `previousJsonContent` 就是它被撤销时的状态（即当前状态）
    const newOpForHistory: AnnotationOperation = {
      type: opToRedo.type,
      description: opToRedo.description,
      previousJsonContent: currentJsonContent,
    };
    setOperationHistory(prev => ({ ...prev, [currentIndex]: [...(prev[currentIndex] || []), newOpForHistory] }));

    // 执行重做：恢复到该操作执行后的JSON状态
    setCurrentJsonContent(opToRedo.currentJsonContent);

    // 从重做历史中移除该操作
    setRedoHistory(prev => ({ ...prev, [currentIndex]: history.slice(1) }));

    message.success(`${t.redo}: ${opToRedo.description}`);
  }, [currentIndex, redoHistory, currentJsonContent, t, setOperationHistory, setRedoHistory]);

  // --- KG (Box Mode) Specific Functions ---
  const handleAddComponent = () => {
    if (newComponentName && !box_kgComponentMap[newComponentName]) {
      setBox_kgComponentMap(prev => ({...prev, [newComponentName]: { color: generateRandomColor() }}));
      message.success(t.componentAdded.replace('%s', newComponentName));
      setNewComponentName('');
    }
  };

  const handleComponentChange = (value: string) => {
    setBox_selectedJsonName(value);
    if (value && !box_kgComponentMap[value]) {
      setBox_kgComponentMap(prev => ({...prev, [value]: { color: generateRandomColor() }}));
      message.success(t.componentAdded.replace('%s', value));
    }
  };

  const handleTypeChange = (value: string) => {
    setBox_selectedJsonType(value);
    if (value && !box_kgTypeMap.includes(value)) {
      setBox_kgTypeMap(prev => [...prev, value]);
      message.success(t.typeAdded.replace('%s', value));
    }
  };

  const handleApplyAiProperties = (properties: object) => {
    if (typeof properties !== 'object' || properties === null) return;
    const newProps = objectToProperties(properties);
    const existingPropsMap = new Map(kgNodeProps.map(p => [p.key, p.value]));
    newProps.forEach(p => existingPropsMap.set(p.key, p.value));
    const mergedProps = Array.from(existingPropsMap, ([key, value]) => ({ key, value }));
    setKgNodeProps(mergedProps);
    kgForm.setFieldsValue({ properties: mergedProps });
    setIsKgDirty(true);
    message.success("AI properties have been applied!");
  };

  const handleSendMessage = () => {
    if (!userChatInput.trim()) return;
    const newUserMessage: ChatMessage = { sender: 'user', content: userChatInput, timestamp: new Date().toISOString() };
    setChatHistory(prev => [...prev, newUserMessage]);
    setUserChatInput('');
    setIsAiResponding(true);
    setTimeout(() => { // Mock AI response
      let aiResponseContent: string | object = "I'm not sure. Can you describe the circuit?";
      const input = userChatInput.toLowerCase();
      if (input.includes('low pass filter')) {
        aiResponseContent = { type: "filter", subtype: "low-pass", order: 1 };
      } else if (input.includes('current mirror')) {
        aiResponseContent = { type: "current_mirror", subtype: "simple" };
      }
      const newAiMessage: ChatMessage = { sender: 'ai', content: aiResponseContent, timestamp: new Date().toISOString() };
      setChatHistory(prev => [...prev, newAiMessage]);
      setIsAiResponding(false);
    }, 1500);
  };

  // ===================================================================
  // RENDER LOGIC
  // ===================================================================

  const renderToolSider = () => {
    // 统一的工具按钮列表

    const unifiedTools = (
      <>
        <Tooltip title={t.selectTool} placement="right">
          <Button onClick={() => setActiveTool('select')} type={activeTool === 'select' ? 'primary' : 'text'} className="tool-button" icon={<FontAwesomeIcon icon={faMousePointer} />} disabled={!hasWorkspace || disabledUI} />
        </Tooltip>
        <Tooltip title={t.drawingMode} placement="right">
          <Button onClick={() => setActiveTool('draw')} type={activeTool === 'draw' ? 'primary' : 'text'} className="tool-button" icon={<FontAwesomeIcon icon={faPen} />} disabled={!hasWorkspace || disabledUI} />
        </Tooltip>
        <Tooltip title={t.diagonalTool} placement="right">
          <Button onClick={() => setActiveTool('diagonal')} type={activeTool === 'diagonal' ? 'primary' : 'text'} className="tool-button" icon={<FontAwesomeIcon icon={faDrawPolygon} />} disabled={!hasWorkspace || disabledUI} />
        </Tooltip>
        <Tooltip title={t.coloringMode} placement="right">
          <Button onClick={() => setActiveTool('stain')} type={activeTool === 'stain' ? 'primary' : 'text'} className="tool-button" icon={<FontAwesomeIcon icon={faPaintBrush} />} disabled={!hasWorkspace || disabledUI} />
        </Tooltip>
        <Tooltip title={t.deleteTool} placement="right">
          <Button onClick={() => setActiveTool('delete')} type={activeTool === 'delete' ? 'primary' : 'text'} className="tool-button" icon={<FontAwesomeIcon icon={faTrash} />} danger={activeTool === 'delete'} disabled={!hasWorkspace || disabledUI} />
        </Tooltip>

        {/*
          修改区域:
          - 删除了 <Popover> 组件。
          - 保留了 Tooltip 和 Button，使其成为一个简单的工具选择按钮。
        */}
        <Tooltip title={t.regionDelete} placement="right">
          <Button
            onClick={() => setActiveTool('region-delete')}
            type={activeTool === 'region-delete' ? 'primary' : 'text'}
            className="tool-button"
            icon={<FontAwesomeIcon icon={faEraser} />}
            danger={activeTool === 'region-delete'}
            disabled={!hasWorkspace || disabledUI}
          />
        </Tooltip>
      </>
    );

    return (
      <Sider width={60} className="unified-tool-sider" theme="light">
        <Space direction="vertical" align="center" style={{ width: '100%', paddingTop: '16px' }}>
          <Tooltip title={t.magnifier} placement="right">
            <Button onClick={() => setIsMagnifierVisible(p => !p)} type={isMagnifierVisible ? 'primary' : 'text'} className="tool-button" icon={<FontAwesomeIcon icon={faSearchPlus} />} disabled={!hasWorkspace || disabledUI} />
          </Tooltip>
          <Divider style={{ margin: '8px 0' }} />
          {unifiedTools}
          <Divider style={{ margin: '8px 0' }} />
          <Tooltip title={t.aiAnnotation} placement="right">
            <Button onClick={handleAiAnnotation} type="text" className="tool-button" icon={<FontAwesomeIcon icon={faRobot} />} loading={isAiAnnotating} disabled={!currentImageDetails || disabledUI} />
          </Tooltip>
        </Space>
      </Sider>
    );
  };

  // FILE: src/pages/Annotation/index.tsx

  const renderAnnotationsPanel = () => {
    const allAnnotations = useMemo(() => {
      const boxAnnos = box_parsedYoloData.map(item => ({
        type: 'box' as const,
        id: item.name,
        name: item.name,
        category: box_classMap[item.classIdx]?.label || '未知类别',
        color: box_classMap[item.classIdx]?.color || '#808080',
        data: item
      }));
      const lineAnnos = localAnnotations.filter(a => 'points' in a).map(item => ({
        type: 'diagonal' as const,
        id: item.id,
        name: item.category,
        category: item.category,
        color: item.color,
        data: item
      }));
      return [...boxAnnos, ...lineAnnos];
    }, [box_parsedYoloData, localAnnotations, box_classMap]);

    const handlePanelChange = (key: string | string[] | undefined) => {
      const newKey = Array.isArray(key) ? key[0] : (typeof key === 'string' ? key : null);
      if (!newKey) {
        setBox_selectedBoxName(null);
        setMask_selectedAnnotationId(null);
        return;
      }

      const selectedItem = allAnnotations.find(a => a.id === newKey);
      if (selectedItem) {
        if (selectedItem.type === 'box') {
          setBox_selectedBoxName(selectedItem.id);
          setMask_selectedAnnotationId(null);
        } else {
          setMask_selectedAnnotationId(selectedItem.id);
          setBox_selectedBoxName(null);
        }
      }
    };

    const activeKey = box_selectedBoxName || mask_selectedAnnotationId;

    return (
      <div className="tab-pane-content">
        <div style={{ flexShrink: 0 }}>

          {/* --- 新增代码开始 --- */}
          {/* 当区域删除工具激活时，显示其专属设置面板 */}
          {activeTool === 'region-delete' && (
            <>
              <Title level={5}>{t.regionDelete}</Title>
              <Form layout="vertical">
                <Form.Item label={t.regionDeleteMode}>
                  <Radio.Group onChange={(e: RadioChangeEvent) => setRegionDeleteMode(e.target.value)} value={regionDeleteMode}>
                    <Radio.Button value="contain">{t.fullyContained}</Radio.Button>
                    <Radio.Button value="intersect">{t.intersecting}</Radio.Button>
                  </Radio.Group>
                </Form.Item>
              </Form>
              <Alert message="在画布上拖拽出一个矩形区域来删除其中的标注。" type="info" showIcon style={{marginBottom: 16}}/>
              <Divider />
            </>
          )}
          {/* --- 新增代码结束 --- */}

          <Form layout="vertical">
            <Form.Item label={t.category} style={{ display: activeTool === 'draw' ? 'block' : 'none' }}>
              <Select value={box_currentClassIndex} onChange={setBox_currentClassIndex} style={{ width: '100%' }}>
                {Object.entries(box_classMap).map(([idx, { color, label }]) => (
                  <Option key={idx} value={parseInt(idx)}>
                    <Space><div style={{ width: '16px', height: '16px', backgroundColor: color, borderRadius: '3px', border: '1px solid #ccc' }} />{`[${idx}] ${label}`}</Space>
                  </Option>
                ))}
              </Select>
            </Form.Item>
            <Form.Item label={t.category} style={{ display: activeTool === 'diagonal' ? 'block' : 'none' }}>
              <Select value={mask_currentCategory} onChange={setMask_currentCategory} disabled={!hasWorkspace || mask_categories.length === 0} placeholder={t.noCategoriesFound}>
                {mask_categories.map((cat, index) => <Option key={cat} value={cat}> <Space> <div style={{ width: '14px', height: '14px', backgroundColor: mask_categoryColors[cat] || '#ccc', borderRadius: '3px' }} /> {`[${index}] ${cat}`} </Space> </Option>)}
              </Select>
            </Form.Item>
            <Form.Item label={t.chooseJsonName} style={{ display: activeTool === 'stain' ? 'block' : 'none' }}>
              <Select showSearch placeholder={t.chooseJsonName} value={box_selectedJsonName} onChange={handleComponentChange} style={{ width: '100%' }} filterOption={(input, option) => (option?.value ?? '').toLowerCase().includes(input.toLowerCase())} options={Object.keys(box_kgComponentMap).map(name => ({ value: name, label: name }))} />
            </Form.Item>
            <Form.Item label={t.chooseJsonType} style={{ display: activeTool === 'stain' ? 'block' : 'none' }}>
              <Select showSearch placeholder={t.chooseJsonType} value={box_selectedJsonType} onChange={handleTypeChange} style={{ width: '100%' }} filterOption={(input, option) => (option?.value ?? '').toLowerCase().includes(input.toLowerCase())} options={box_kgTypeMap.map(type => ({ value: type, label: type }))} />
            </Form.Item>
          </Form>
          <Divider />
          <Title level={5} style={{ marginBottom: 8 }}>{t.annotations}</Title>
        </div>
        {allAnnotations.length > 0 ? (
          <div className="annotation-collapse-container">
            <Collapse accordion activeKey={activeKey || undefined} onChange={handlePanelChange} ghost>
              {allAnnotations.map((item) => (
                <Panel
                  key={item.id}
                  header={
                    <Flex justify="space-between" align="center" style={{ width: '100%' }}>
                      <Space>
                        <div className="color-indicator" style={{ backgroundColor: item.color }} />
                        <Text className="category-name-text" title={item.name} ellipsis>{item.name}</Text>
                      </Space>
                      <Tooltip title={t.deleteAnnotationTooltip}>
                        <Button
                          icon={<FontAwesomeIcon icon={faTrash} />}
                          type="text" danger size="small"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (item.type === 'box') {
                              handleDeleteAnnotationByName_Box(item.id);
                            } else {
                              // For lines, we need a specific handler
                              const apiData = parseJsonContent(currentJsonContent);
                              const segIdParts = item.id.split('_');
                              const srcId = parseInt(segIdParts[1]);
                              const dstId = parseInt(segIdParts[2]);

                              if (apiData.segments) {
                                const segIndex = apiData.segments.findIndex(s => s.src_key_point_id === srcId && s.dst_key_point_id === dstId);
                                if (segIndex > -1) {
                                  apiData.segments.splice(segIndex, 1);
                                  pushHistory('delete', `删除线: ${item.category}`);
                                  setCurrentJsonContent(stringifyJsonContent(apiData));
                                }
                              }
                            }
                          }}
                        />
                      </Tooltip>
                    </Flex>
                  }>
                  <Descriptions bordered size="small" column={1} className="annotation-details">
                    {item.type === 'box' ? (
                      <>
                        <Descriptions.Item label={t.category}>{item.category}</Descriptions.Item>
                        <Descriptions.Item label="Center X">{(item.data as any).x.toFixed(4)}</Descriptions.Item>
                        <Descriptions.Item label="Center Y">{(item.data as any).y.toFixed(4)}</Descriptions.Item>
                        <Descriptions.Item label="Width">{(item.data as any).w.toFixed(4)}</Descriptions.Item>
                        <Descriptions.Item label="Height">{(item.data as any).h.toFixed(4)}</Descriptions.Item>
                      </>
                    ) : (
                      <>
                        <Descriptions.Item label="Type">{t.shapeDiag}</Descriptions.Item>
                        <Descriptions.Item label="P1">{`(${(item.data as ViewDiagonalAnnotation).points[0].x.toFixed(1)}, ${(item.data as ViewDiagonalAnnotation).points[0].y.toFixed(1)})`}</Descriptions.Item>
                        <Descriptions.Item label="P2">{`(${(item.data as ViewDiagonalAnnotation).points[1].x.toFixed(1)}, ${(item.data as ViewDiagonalAnnotation).points[1].y.toFixed(1)})`}</Descriptions.Item>
                        <Descriptions.Item label={t.thicknessLabel}>{(item.data as ViewDiagonalAnnotation).thickness}</Descriptions.Item>
                      </>
                    )}
                  </Descriptions>
                </Panel>
              ))}
            </Collapse>
          </div>
        ) : <Text type="secondary" style={{ textAlign: 'center', display: 'block', paddingTop: '20px' }}>{t.noAnnotations}</Text>}
      </div>
    );
  };

  // === 在函数 renderRawDataPanel() 之前增加新函数 ===

// === 替换函数: handleBoxClassDelete() ===
  const handleBoxClassDelete = (indexToDelete: number) => {
    const classToDelete = box_classMap[indexToDelete];
    if (!classToDelete) return;

    Modal.confirm({
      title: t.globalDeleteConfirmTitle.replace('%s', classToDelete.label),
      content: t.globalDeleteConfirmContent,
      okText: t.confirmDelete,
      okType: 'danger',
      cancelText: t.cancel,
      onOk: async () => {
        setAppBusy(true);
        const loadingKey = 'globalDelete';
        message.loading({ content: '正在开始全局删除...', key: loadingKey, duration: 0 });

        const labelToDelete = classToDelete.label;
        let totalFilesAffected = 0;
        let totalAnnotationsRemoved = 0;

        try {
          for (const [index, imageKey] of imageKeys.entries()) {
            message.loading({ content: `正在处理: ${index + 1}/${imageKeys.length} (${imageKey})`, key: loadingKey, duration: 0 });

            let jsonStrSource: string | null;
            if (imageKey === currentImageKey) {
              jsonStrSource = currentJsonContent;
            } else {
              const sourceData = await workspaceService.loadDataForImage(imageKey);
              jsonStrSource = sourceData.jsonContent;
            }

            const apiData = parseJsonContent(jsonStrSource);
            if (!apiData.cpnts || apiData.cpnts.length === 0) continue;

            const originalCount = apiData.cpnts.length;
            const newCpnts = apiData.cpnts.filter(cpnt => cpnt.type !== labelToDelete);

            if (originalCount > newCpnts.length) {
              totalFilesAffected++;
              totalAnnotationsRemoved += (originalCount - newCpnts.length);
              apiData.cpnts = newCpnts;
              const newJsonForFile = stringifyJsonContent(apiData);
              await workspaceService.updateJsonForImage(imageKey, newJsonForFile);

              if (imageKey === currentImageKey) {
                setCurrentJsonContent(newJsonForFile);
                if (currentImageDetails) {
                  setCurrentJsonContent(convertCpntsToYolo(newCpnts, currentImageDetails.width, currentImageDetails.height, box_classMap));
                }
              }
            }
          }

          const newMap = { ...box_classMap };
          delete newMap[indexToDelete];
          setBox_classMap(newMap);
          if (box_currentClassIndex === indexToDelete) {
            setBox_currentClassIndex(Object.keys(newMap)[0] ? parseInt(Object.keys(newMap)[0]) : 0);
          }

          message.success({ content: `全局删除完成！共影响 ${totalFilesAffected} 个文件，删除 ${totalAnnotationsRemoved} 个标注。`, key: loadingKey, duration: 5 });

          // 新增：清空当前文件的历史记录，因为全局操作不可撤销
          setOperationHistory(prev => ({ ...prev, [currentIndex]: [] }));
          setRedoHistory(prev => ({ ...prev, [currentIndex]: [] }));

        } catch (error: any) {
          console.error("Global class delete failed:", error);
          message.error({ content: `操作失败: ${error.message}`, key: loadingKey, duration: 5 });
        } finally {
          setAppBusy(false);
        }
      }
    });
  };

// === 替换函数: handleBoxClassRename() ===
  const handleBoxClassRename = (indexToRename: number, newLabel: string, targetInput: HTMLInputElement) => {
    const oldClass = box_classMap[indexToRename];
    if (!oldClass || !newLabel || oldClass.label === newLabel) {
      if (targetInput) targetInput.value = oldClass.label;
      return;
    }
    if (Object.values(box_classMap).some(c => c.label === newLabel)) {
      message.error(`类别名称 "${newLabel}" 已存在。`);
      if (targetInput) targetInput.value = oldClass.label;
      return;
    }

    const oldLabel = oldClass.label;

    Modal.confirm({
      title: t.globalRenameConfirmTitle,
      content: t.globalRenameConfirmContent.replace('%s', oldLabel).replace('%s', newLabel),
      okText: t.confirmDelete,
      cancelText: t.cancel,
      onOk: async () => {
        setAppBusy(true);
        const loadingKey = 'globalRename';
        message.loading({ content: '正在开始全局重命名...', key: loadingKey, duration: 0 });

        let totalFilesAffected = 0;
        let totalAnnotationsUpdated = 0;

        const newClassMap = { ...box_classMap };
        newClassMap[indexToRename] = { ...newClassMap[indexToRename], label: newLabel };

        try {
          for (const [index, imageKey] of imageKeys.entries()) {
            message.loading({ content: `正在处理: ${index + 1}/${imageKeys.length} (${imageKey})`, key: loadingKey, duration: 0 });

            let jsonStrSource: string | null;
            if (imageKey === currentImageKey) {
              jsonStrSource = currentJsonContent;
            } else {
              const sourceData = await workspaceService.loadDataForImage(imageKey);
              jsonStrSource = sourceData.jsonContent;
            }

            const apiData = parseJsonContent(jsonStrSource);
            if (!apiData.cpnts || apiData.cpnts.length === 0) continue;

            let updatedInThisFile = 0;
            const newCpnts = apiData.cpnts.map(cpnt => {
              if (cpnt.type === oldLabel) {
                updatedInThisFile++;
                let newCpntName = cpnt.name;
                if (newCpntName && newCpntName.startsWith(oldLabel)) {
                  newCpntName = newLabel + newCpntName.substring(oldLabel.length);
                }
                return { ...cpnt, type: newLabel, name: newCpntName };
              }
              return cpnt;
            });

            if (updatedInThisFile > 0) {
              totalFilesAffected++;
              totalAnnotationsUpdated += updatedInThisFile;
              apiData.cpnts = newCpnts;
              const newJsonForFile = stringifyJsonContent(apiData);
              await workspaceService.updateJsonForImage(imageKey, newJsonForFile);

              if (imageKey === currentImageKey) {
                setCurrentJsonContent(newJsonForFile);
              }
            }
          }

          setBox_classMap(newClassMap);
          message.success({ content: `全局重命名完成！共影响 ${totalFilesAffected} 个文件，更新 ${totalAnnotationsUpdated} 个标注。`, key: loadingKey, duration: 5 });

          // 新增：清空当前文件的历史记录
          setOperationHistory(prev => ({ ...prev, [currentIndex]: [] }));
          setRedoHistory(prev => ({ ...prev, [currentIndex]: [] }));

        } catch (error: any) {
          console.error("Global class rename failed:", error);
          message.error({ content: `操作失败: ${error.message}`, key: loadingKey, duration: 5 });
          if (targetInput) targetInput.value = oldLabel;
        } finally {
          setAppBusy(false);
        }
      }
    });
  };

// === 替换函数: handleMaskCategoryDelete() ===
  const handleMaskCategoryDelete = (categoryToDelete: string) => {
    Modal.confirm({
      title: t.globalDeleteConfirmTitle.replace('%s', categoryToDelete),
      content: t.globalDeleteConfirmContent,
      okText: t.confirmDelete,
      okType: 'danger',
      cancelText: t.cancel,
      onOk: async () => {
        setAppBusy(true);
        const loadingKey = 'globalMaskDelete';
        message.loading({ content: '正在开始全局删除...', key: loadingKey, duration: 0 });

        let totalFilesAffected = 0;
        let totalAnnotationsRemoved = 0;

        try {
          for (const [index, imageKey] of imageKeys.entries()) {
            message.loading({ content: `正在处理: ${index + 1}/${imageKeys.length} (${imageKey})`, key: loadingKey, duration: 0 });

            let jsonStrSource: string | null;
            if (imageKey === currentImageKey) {
              jsonStrSource = currentJsonContent;
            } else {
              const sourceData = await workspaceService.loadDataForImage(imageKey);
              jsonStrSource = sourceData.jsonContent;
            }

            const apiData = parseJsonContent(jsonStrSource);
            if (!apiData.key_points || apiData.key_points.length === 0) continue;

            const kptsToDeleteIds = new Set(apiData.key_points.filter(kpt => kpt.net === categoryToDelete).map(kpt => kpt.id));
            if (kptsToDeleteIds.size === 0) continue;

            const originalSegmentsCount = apiData.segments?.length || 0;
            const newSegments = (apiData.segments || []).filter(seg => !kptsToDeleteIds.has(seg.src_key_point_id) && !kptsToDeleteIds.has(seg.dst_key_point_id));
            const removedCount = originalSegmentsCount - newSegments.length;

            if (removedCount > 0) {
              totalFilesAffected++;
              totalAnnotationsRemoved += removedCount;
              apiData.segments = newSegments;
              apiData.key_points = apiData.key_points.filter(kpt => kpt.net !== categoryToDelete);
              const newJsonForFile = stringifyJsonContent(apiData);
              await workspaceService.updateJsonForImage(imageKey, newJsonForFile);

              if (imageKey === currentImageKey) {
                setCurrentJsonContent(newJsonForFile);
              }
            }
          }

          setMask_categories(cats => cats.filter(c => c !== categoryToDelete));
          const newColors = { ...mask_categoryColors };
          delete newColors[categoryToDelete];
          setMask_categoryColors(newColors);
          if (mask_currentCategory === categoryToDelete) {
            setMask_currentCategory(mask_categories.filter(c => c !== categoryToDelete)[0] || "");
          }

          message.success({ content: `全局删除完成！共影响 ${totalFilesAffected} 个文件，删除 ${totalAnnotationsRemoved} 个标注。`, key: loadingKey, duration: 5 });

          // 新增：清空当前文件的历史记录
          setOperationHistory(prev => ({ ...prev, [currentIndex]: [] }));
          setRedoHistory(prev => ({ ...prev, [currentIndex]: [] }));

        } catch (error: any) {
          console.error("Global mask category delete failed:", error);
          message.error({ content: `操作失败: ${error.message}`, key: loadingKey, duration: 5 });
        } finally {
          setAppBusy(false);
        }
      }
    });
  };

// === 替换函数: handleMaskCategoryRename() ===
  const handleMaskCategoryRename = (oldCategory: string, newCategory: string, targetInput: HTMLInputElement) => {
    if (!newCategory || oldCategory === newCategory) {
      if(targetInput) targetInput.value = oldCategory;
      return;
    }
    if (mask_categories.includes(newCategory)) {
      message.error(`类别名称 "${newCategory}" 已存在。`);
      if(targetInput) targetInput.value = oldCategory;
      return;
    }

    Modal.confirm({
      title: t.globalRenameConfirmTitle,
      content: t.globalRenameConfirmContent.replace('%s', oldCategory).replace('%s', newCategory),
      okText: t.confirmDelete,
      cancelText: t.cancel,
      onOk: async () => {
        setAppBusy(true);
        const loadingKey = 'globalMaskRename';
        message.loading({ content: '正在开始全局重命名...', key: loadingKey, duration: 0 });

        let totalFilesAffected = 0;
        let totalAnnotationsUpdated = 0;

        const newColors = { ...mask_categoryColors };
        if (newColors[oldCategory]) {
          newColors[newCategory] = newColors[oldCategory];
          delete newColors[oldCategory];
        } else {
          newColors[newCategory] = generateRandomColor();
        }

        try {
          for (const [index, imageKey] of imageKeys.entries()) {
            message.loading({ content: `正在处理: ${index + 1}/${imageKeys.length} (${imageKey})`, key: loadingKey, duration: 0 });

            let jsonStrSource: string | null;
            if (imageKey === currentImageKey) {
              jsonStrSource = currentJsonContent;
            } else {
              const sourceData = await workspaceService.loadDataForImage(imageKey);
              jsonStrSource = sourceData.jsonContent;
            }

            const apiData = parseJsonContent(jsonStrSource);
            if (!apiData.key_points || apiData.key_points.length === 0) continue;

            let updatedInThisFile = 0;
            apiData.key_points = apiData.key_points.map(kpt => {
              if (kpt.net === oldCategory) {
                updatedInThisFile++;
                return { ...kpt, net: newCategory };
              }
              return kpt;
            });

            if (updatedInThisFile > 0) {
              totalFilesAffected++;
              totalAnnotationsUpdated += updatedInThisFile;
              const newJsonForFile = stringifyJsonContent(apiData);
              await workspaceService.updateJsonForImage(imageKey, newJsonForFile);

              if (imageKey === currentImageKey) {
                setCurrentJsonContent(newJsonForFile);
              }
            }
          }

          setMask_categories(cats => cats.map(c => c === oldCategory ? newCategory : c));
          setMask_categoryColors(newColors);
          if (mask_currentCategory === oldCategory) {
            setMask_currentCategory(newCategory);
          }

          message.success({ content: `全局重命名完成！共影响 ${totalFilesAffected} 个文件，更新 ${totalAnnotationsUpdated} 个标注。`, key: loadingKey, duration: 5 });

          // 新增：清空当前文件的历史记录
          setOperationHistory(prev => ({ ...prev, [currentIndex]: [] }));
          setRedoHistory(prev => ({ ...prev, [currentIndex]: [] }));

        } catch (error: any) {
          console.error("Global mask category rename failed:", error);
          message.error({ content: `操作失败: ${error.message}`, key: loadingKey, duration: 5 });
          if(targetInput) targetInput.value = oldCategory;
        } finally {
          setAppBusy(false);
        }
      }
    });
  };

  const handleAddNewMaskCategory = () => {
    let newCatName: string = '';

    Modal.confirm({
      title: t.addClass,
      content: (
        <Input
          placeholder={t.className}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
            newCatName = e.target.value;
          }}
        />
      ),
      onOk: () => {
        const trimmedName = newCatName.trim();
        if (!trimmedName) {
          message.warning("类别名称不能为空。");
          return Promise.reject(new Error("Category name cannot be empty."));
        }
        if (mask_categories.includes(trimmedName)) {
          message.warning(`类别 "${trimmedName}" 已存在。`);
          return Promise.reject(new Error(`Category "${trimmedName}" already exists.`));
        }
        setMask_categories(prev => [...prev, trimmedName]);
        setMask_categoryColors(prev => ({...prev, [trimmedName]: generateRandomColor()}));
        message.success(`已添加新类别: ${trimmedName}`);
      },
      okText: t.confirmDelete,
      cancelText: t.cancel,
    });
  };

  // === 替换函数: renderRawDataPanel in Annotation/index.tsx ===
  const renderRawDataPanel = () => {
    // 派生出只用于展示的JSON内容 (仅含key_points和segments)
    const displayedJsonContent = useMemo(() => {
      try {
        if (!currentJsonContent) return "{}";
        const parsed = parseJsonContent(currentJsonContent);
        const displayData: Partial<ApiResponse> = {
          key_points: parsed.key_points,
          segments: parsed.segments,
        };
        return stringifyJsonContent(displayData);
      } catch (e) {
        console.error("Error creating display JSON:", e);
        return "{}"; // fallback
      }
    }, [currentJsonContent]);

    return (
      <div className="tab-pane-content">
        <Tabs defaultActiveKey="json" type="card" style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
          <TabPane tab="JSON" key="json" style={{ flexGrow: 1, display: 'flex', flexDirection: 'column' }}>
            <textarea
              value={displayedJsonContent}
              className="data-content-textarea"
              readOnly
              placeholder="Annotation data (KeyPoints, Segments) will appear here."
            />
          </TabPane>
          <TabPane tab="YOLO" key="yolo" style={{ flexGrow: 1, display: 'flex', flexDirection: 'column' }}>
            {/* 直接使用我们已经派生好的 currentYoloContent */}
            <textarea
              value={currentYoloContent || ""}
              className="data-content-textarea"
              readOnly
              placeholder="YOLO format data will appear here."
            />
          </TabPane>
          <TabPane tab="Netlist (.scs)" key="scs" style={{ flexGrow: 1, display: 'flex', flexDirection: 'column' }}>
            <textarea
              value={netlistScsContent || ""}
              className="data-content-textarea"
              readOnly
              placeholder="Netlist (SCS format) will be shown here."
            />
          </TabPane>
          <TabPane tab="Netlist (.cdl)" key="cdl" style={{ flexGrow: 1, display: 'flex', flexDirection: 'column' }}>
            <textarea
              value={netlistCdlContent || ""}
              className="data-content-textarea"
              readOnly
              placeholder="Netlist (CDL format) will be shown here."
            />
          </TabPane>
        </Tabs>
      </div>
    );
  };

  // === 替换函数: renderManagementPanel() ===
  const renderManagementPanel = () => {
    return (
      <div className="tab-pane-content">
        <Tabs defaultActiveKey="class" type="card" style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>

          <TabPane tab={<span><FontAwesomeIcon icon={faTags} style={{ marginRight: 8 }} />{t.classManagement}</span>} key="class">
            <div className="class-management-wrapper">
              <Flex justify="space-between" align="center">
                <Title level={5} style={{ margin: 0 }}>{t.classManagement} (Boxes)</Title>
                <Space.Compact>
                  <Tooltip title={t.importClasses}>
                    <Button
                      icon={<FontAwesomeIcon icon={faFileImport} />}
                      onClick={() => classesFileRef.current?.click()}
                    />
                  </Tooltip>
                  <Tooltip title={t.exportClasses}>
                    <Button
                      icon={<FontAwesomeIcon icon={faFileExport} />}
                      onClick={handleExportClasses}
                    />
                  </Tooltip>
                </Space.Compact>
              </Flex>
              <input
                type="file"
                ref={classesFileRef}
                onChange={handleImportClasses}
                style={{ display: 'none' }}
                accept=".txt"
              />
              <div className="class-list-container" style={{ marginTop: 16 }}>
                <List size="small" dataSource={Object.entries(box_classMap)} renderItem={([idx, { label, color }]) => {
                  const index = parseInt(idx);
                  return (
                    // --- 修正: 增加了唯一的 key 属性 ---
                    <List.Item key={index}>
                      <div className="class-management-item">
                        <input type="color" value={color} className="color-picker-input" onChange={e => {
                          const newClassMap = { ...box_classMap, [index]: { ...box_classMap[index], color: e.target.value } };
                          setBox_classMap(newClassMap); // 颜色变化只影响显示，无需修改核心JSON
                        }} />
                        <Input defaultValue={label} placeholder={t.className} onBlur={e => handleBoxClassRename(index, e.target.value, e.target)} onPressEnter={(e) => e.currentTarget.blur()} />
                        <Tooltip title={t.delete}>
                          <Button icon={<FontAwesomeIcon icon={faMinusCircle} />} danger onClick={() => handleBoxClassDelete(index)} />
                        </Tooltip>
                      </div>
                    </List.Item>
                  );
                }} />
              </div>
              <Button icon={<FontAwesomeIcon icon={faPlus} />} block style={{ marginTop: 16 }} onClick={() => {
                const newIndex = Object.keys(box_classMap).length > 0 ? Math.max(...Object.keys(box_classMap).map(Number)) + 1 : 0;
                setBox_classMap(prev => ({ ...prev, [newIndex]: { label: `new_class_${newIndex}`, color: generateRandomColor() } }));
              }}>{t.addClass}</Button>
            </div>
            <Divider />
            <div className="class-management-wrapper">
              <Flex justify="space-between" align="center" style={{ marginBottom: 16 }}>
                <Title level={5} style={{ margin: 0 }}>{t.classManagement} (Lines)</Title>
              </Flex>
              <div className="class-list-container">
                <List size="small" dataSource={mask_categories} renderItem={(cat: string) => (
                  // --- 修正: 增加了唯一的 key 属性 ---
                  <List.Item key={cat}>
                    <div className="class-management-item">
                      <input type="color" value={mask_categoryColors[cat] || '#cccccc'} onChange={(e: ChangeEvent<HTMLInputElement>) => setMask_categoryColors(p => ({ ...p, [cat]: e.target.value }))} className="color-picker-input" />
                      <Input defaultValue={cat} placeholder={t.className} onBlur={(e) => handleMaskCategoryRename(cat, e.target.value, e.target)} onPressEnter={(e) => e.currentTarget.blur()} />
                      <Tooltip title={t.delete}>
                        <Button icon={<FontAwesomeIcon icon={faMinusCircle} />} danger onClick={() => handleMaskCategoryDelete(cat)} />
                      </Tooltip>
                    </div>
                  </List.Item>
                )} />
              </div>
              <Button icon={<FontAwesomeIcon icon={faPlus} />} block style={{ marginTop: 16 }} onClick={handleAddNewMaskCategory}>
                {t.addClass}
              </Button>
            </div>
          </TabPane>

          <TabPane tab={<span><FontAwesomeIcon icon={faCubes} style={{ marginRight: 8 }} />{t.componentManagement}</span>} key="component">
            <div className="component-management-wrapper">
              <Flex justify="space-between" align="center">
                <Title level={5} style={{ margin: 0 }}>{t.componentManagement}</Title>
                <Space.Compact>
                  <Tooltip title="导入组件列表 (.json)">
                    <Button
                      icon={<FontAwesomeIcon icon={faFileImport} />}
                      onClick={() => {
                        const input = document.createElement('input');
                        input.type = 'file';
                        input.accept = '.json';
                        input.onchange = (e) => handleImportKgComponents(e as any);
                        input.click();
                      }}
                    />
                  </Tooltip>
                  <Tooltip title="导出组件列表 (.json)">
                    <Button
                      icon={<FontAwesomeIcon icon={faFileExport} />}
                      onClick={handleExportKgComponents}
                    />
                  </Tooltip>
                </Space.Compact>
              </Flex>
              <div className="class-list-container" style={{ marginTop: 16 }}>
                <List size="small" dataSource={Object.entries(box_kgComponentMap)} renderItem={([name, { color }]) => (
                  // --- 修正: 增加了唯一的 key 属性 ---
                  <List.Item key={name}>
                    <div className="class-management-item">
                      <input type="color" value={color} className="color-picker-input" onChange={e => {
                        setBox_kgComponentMap(prev => ({...prev, [name]: { color: e.target.value }}));
                      }} />
                      <Input defaultValue={name} placeholder={t.componentName} onBlur={e => {
                        const newName = e.target.value;
                        if (newName && newName !== name && !box_kgComponentMap[newName]) {
                          const newMap = {...box_kgComponentMap};
                          newMap[newName] = newMap[name];
                          delete newMap[name];
                          setBox_kgComponentMap(newMap);
                        } else {
                          e.target.value = name;
                        }
                      }} />
                      <Tooltip title={t.delete}>
                        <Button icon={<FontAwesomeIcon icon={faMinusCircle} />} danger onClick={() => {
                          const newMap = {...box_kgComponentMap};
                          delete newMap[name];
                          setBox_kgComponentMap(newMap);
                        }} />
                      </Tooltip>
                    </div>
                  </List.Item>
                )} />
              </div>
              <Space.Compact style={{ width: '100%', marginTop: 8 }}>
                <Input placeholder={t.newComponentName} value={newComponentName} onChange={e => setNewComponentName(e.target.value)} onPressEnter={handleAddComponent} />
                <Button type="primary" icon={<FontAwesomeIcon icon={faPlus} />} onClick={handleAddComponent}>{t.addComponent}</Button>
              </Space.Compact>
            </div>
          </TabPane>

          <TabPane tab={<span><FontAwesomeIcon icon={faFolderTree} style={{ marginRight: 8 }} />{t.typeManagement}</span>} key="type">
            <div className="type-management-wrapper">
              <Flex justify="space-between" align="center">
                <Title level={5} style={{ margin: 0 }}>{t.typeManagement}</Title>
                <Space.Compact>
                  <Tooltip title="导入类型列表 (.json)">
                    <Button
                      icon={<FontAwesomeIcon icon={faFileImport} />}
                      onClick={() => {
                        const input = document.createElement('input');
                        input.type = 'file';
                        input.accept = '.json';
                        input.onchange = (e) => handleImportKgTypes(e as any);
                        input.click();
                      }}
                    />
                  </Tooltip>
                  <Tooltip title="导出类型列表 (.json)">
                    <Button
                      icon={<FontAwesomeIcon icon={faFileExport} />}
                      onClick={handleExportKgTypes}
                    />
                  </Tooltip>
                </Space.Compact>
              </Flex>
              <div className="class-list-container" style={{ marginTop: 16 }}>
                <List size="small" dataSource={box_kgTypeMap} renderItem={(typeName) => (
                  // --- 修正: 增加了唯一的 key 属性 ---
                  <List.Item key={typeName}>
                    <div className="class-management-item">
                      <Input defaultValue={typeName} placeholder={t.typeName} onBlur={e => {
                        const newType = e.target.value;
                        if (newType && newType !== typeName && !box_kgTypeMap.includes(newType)) {
                          setBox_kgTypeMap(prev => prev.map(t => t === typeName ? newType : t));
                        } else {
                          e.target.value = typeName;
                        }
                      }}/>
                      <Tooltip title={t.delete}><Button icon={<FontAwesomeIcon icon={faMinusCircle} />} danger onClick={() => {
                        setBox_kgTypeMap(prev => prev.filter(t => t !== typeName));
                      }}/></Tooltip>
                    </div>
                  </List.Item>
                )} />
              </div>
              <Space.Compact style={{ width: '100%', marginTop: 8 }}>
                <Input placeholder={t.newTypeName} value={newComponentType} onChange={e => setNewComponentType(e.target.value)} onPressEnter={() => {
                  if (newComponentType && !box_kgTypeMap.includes(newComponentType)) {
                    setBox_kgTypeMap(prev => [...prev, newComponentType]);
                    setNewComponentType('');
                  }
                }}/>
                <Button type="primary" icon={<FontAwesomeIcon icon={faPlus} />} onClick={() => {
                  if (newComponentType && !box_kgTypeMap.includes(newComponentType)) {
                    setBox_kgTypeMap(prev => [...prev, newComponentType]);
                    setNewComponentType('');
                  }
                }}>{t.addType}</Button>
              </Space.Compact>
            </div>
          </TabPane>
        </Tabs>
      </div>
    );
  };

  const renderKgPropertiesEditor = () => (
    <Form.List name="properties">
      {(fields, { add, remove }) => (
        <div className="kg-property-editor">
          {fields.map(({ key, name, ...restField }) => (
            <Space key={key} className="kg-property-row" align="baseline">
              <Form.Item {...restField} name={[name, 'key']} rules={[{ required: true, message: 'Key is required' }]}>
                <Input placeholder={t.propKey} />
              </Form.Item>
              <Form.Item {...restField} name={[name, 'value']}>
                <Input placeholder={t.propValue} />
              </Form.Item>
              <Button type="text" danger icon={<FontAwesomeIcon icon={faMinusCircle} />} onClick={() => remove(name)} />
            </Space>
          ))}
          <Button type="dashed" onClick={() => add({ key: '', value: '' })} block icon={<FontAwesomeIcon icon={faPlus} />}>
            {t.addProperty}
          </Button>
        </div>
      )}
    </Form.List>
  );

  const renderKgChatbot = () => (
    <div className="kg-chat-container">
      <Title level={5}>{t.kgChat}</Title>
      <div className="kg-chat-history">
        {chatHistory.map((msg, index) => (<div key={index} className={`kg-chat-message ${msg.sender}`}>{typeof msg.content === 'string' ? <Text>{msg.content}</Text> : <div><pre>{JSON.stringify(msg.content, null, 2)}</pre><Button size="small" type="primary" ghost style={{ marginTop: 8 }} onClick={() => handleApplyAiProperties(msg.content as object)} icon={<FontAwesomeIcon icon={faPlus} />}>{t.kgChatApply}</Button></div>}</div>))}
        {isAiResponding && <div className="kg-chat-message ai"><Spin size="small" /><Text type="secondary" style={{ marginLeft: 8 }}>{t.kgChatAITyping}</Text></div>}
      </div>
      <Form className="kg-chat-input-form" onFinish={handleSendMessage}><Input.TextArea rows={2} value={userChatInput} onChange={(e) => setUserChatInput(e.target.value)} placeholder={t.kgChatPlaceholder} disabled={isAiResponding} /><Button type="primary" htmlType="submit" loading={isAiResponding}>{t.kgChatSend}</Button></Form>
    </div>
  );

  const renderKgPanel = () => (
    <div className="tab-pane-content" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ flexShrink: 0 }}>
        <Title level={5} style={{ margin: 0 }}>{t.kgAutoSync}</Title>
        <Form
          form={kgForm}
          layout="vertical"
          onValuesChange={(_, allValues) => {
            setKgNodeProps(allValues.properties || []);
            setIsKgDirty(true);
          }}
          disabled={isKgSyncing}
        >
          <Form.Item label={t.kgCircuitName}>
            <Input value={currentNodeName || 'N/A'} readOnly />
          </Form.Item>
          <Form.Item label={t.nodeProperties}>
            {renderKgPropertiesEditor()}
          </Form.Item>
        </Form>
        <div className="kg-feedback-panel">
          <Title level={5} style={{ marginBottom: 8 }}>{t.kgStatus}</Title>
          {kgFeedback ? (
            <Alert
              message={`${kgFeedback.type.toUpperCase()} - ${kgFeedback.timestamp}`}
              description={kgFeedback.message}
              type={kgFeedback.type}
              showIcon
            />
          ) : <Text type="secondary">{t.noDetails}</Text>}

          {kgFeedback?.data && (
            <>
              <Divider style={{ margin: '12px 0' }} />
              <Title level={5} style={{ marginBottom: 8 }}>{t.kgDetails}</Title>
              <Descriptions bordered size="small" column={1}>
                <Descriptions.Item label="name"><TruncatedText text={kgFeedback.data.name} /></Descriptions.Item>
                {objectToProperties(kgFeedback.data.properties).map(prop => (
                  <Descriptions.Item key={prop.key} label={prop.key}>
                    <TruncatedText text={prop.value} />
                  </Descriptions.Item>
                ))}
              </Descriptions>
            </>
          )}
        </div>
      </div>
      <Divider />
      <div style={{ flexGrow: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {renderKgChatbot()}
      </div>
    </div>
  );

// === 替换函数: render() (即 return 部分) ===
  return (
    <Layout className="unified-layout">
      <Header className="unified-top-header">
        <div className="header-left-controls">
          {!isExplorerVisible && (
            <Tooltip title={t.showExplorer} placement="right">
              <Button icon={<FontAwesomeIcon icon={faChevronRight} />} onClick={() => setIsExplorerVisible(true)} />
            </Tooltip>
          )}
        </div>
        <Space className="header-center-controls">
          <Button onClick={() => handleNavigation(-1)} disabled={currentIndex === 0 || !hasWorkspace || disabledUI} icon={<FontAwesomeIcon icon={faChevronLeft} />} />
          <Text className="current-file-text" title={currentImageDetails?.name}>{currentImageDetails ? `${t.currentImage} ${currentImageDetails.name} (${currentIndex + 1}/${imageKeys.length})` : t.noImages}</Text>
          <Button onClick={() => handleNavigation(1)} disabled={currentIndex >= imageKeys.length - 1 || !hasWorkspace || disabledUI} icon={<FontAwesomeIcon icon={faChevronRight} />} />
        </Space>
        <div className="header-right-controls">
          <Tooltip title={t.undo}><Button onClick={performUndo} icon={<FontAwesomeIcon icon={faUndo} />} disabled={currentUndoStackSize === 0 || disabledUI} /></Tooltip>
          <Tooltip title={t.redo}><Button onClick={performRedo} icon={<FontAwesomeIcon icon={faRedo} />} disabled={currentRedoStackSize === 0 || disabledUI} /></Tooltip>
        </div>
      </Header>
      <Layout hasSider>
        {renderToolSider()}
        <Sider width={isExplorerVisible ? explorerWidth : 0} className="unified-explorer-sider" theme="light" collapsible collapsed={!isExplorerVisible} trigger={null} collapsedWidth={0}>
          <div className="file-explorer-container">
            <Flex justify="space-between" align="center" style={{ marginBottom: 8 }}>
              <Title level={5} style={{ margin: 0 }} >{t.fileExplorer}</Title>
              <Space>
                <input
                  type="file"
                  ref={addImagesFileRef}
                  onChange={handleImageAdd}
                  style={{ display: 'none' }}
                  multiple
                  accept=".png,.json"
                />
                <Tooltip title="添加图片/JSON文件">
                  <Button
                    type="text"
                    icon={<FontAwesomeIcon icon={faPlus} />}
                    onClick={() => addImagesFileRef.current?.click()}
                    disabled={!hasWorkspace || isAppBusy}
                  />
                </Tooltip>
                <Tooltip title={t.hideExplorer}><Button type="text" icon={<FontAwesomeIcon icon={faChevronLeft} />} onClick={() => setIsExplorerVisible(false)} /></Tooltip>
              </Space>
            </Flex>
            <Input.Search placeholder={t.searchFiles} onChange={(e) => setFileSearchTerm(e.target.value)} allowClear/>
            <div className="file-list-container">
              <List
                size="small"
                dataSource={imageKeys.filter(key => key.toLowerCase().includes(fileSearchTerm.toLowerCase()))}
                renderItem={(item) => {
                  const originalIndex = imageKeys.findIndex(key => key === item);
                  return (
                    <List.Item
                      className="file-list-item"
                      style={{ backgroundColor: originalIndex === currentIndex ? 'var(--ant-primary-color-deprecated-l-5)' : 'transparent' }}
                    >
                      <span
                        className="file-list-item-text"
                        onClick={() => handleNavigateToIndex(originalIndex)}
                        title={item}
                      >
                       {`[${originalIndex + 1}] ${item}`}
                      </span>
                      <Tooltip title={t.delete}>
                        <Button
                          className="file-list-item-delete-btn"
                          type="text"
                          danger
                          size="small"
                          icon={<FontAwesomeIcon icon={faTrash} />}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleImageDelete(item, originalIndex);
                          }}
                          disabled={isAppBusy}
                        />
                      </Tooltip>
                    </List.Item>
                  );
                }}
                locale={{ emptyText: <Text type="secondary">{t.noImages}</Text> }}
              />
            </div>
          </div>
        </Sider>
        <div className="resizer-horizontal" onMouseDown={() => setIsResizingExplorer(true)} style={{ display: isExplorerVisible ? 'flex' : 'none' }} />
        <Layout className="main-content-wrapper">
          <Content className="canvas-content">
            {isTransitioning && <div className="transition-overlay"><Spin size="large" /></div>}
            <div className={`canvas-wrapper`}>
              <canvas
                ref={canvasRef}
                onMouseDown={disabledUI ? undefined : handleCanvasMouseDown}
                onMouseMove={disabledUI ? undefined : handleCanvasMouseMove}
                onMouseUp={disabledUI ? undefined : handleCanvasMouseUp}
                onClick={disabledUI ? undefined : handleCanvasClick}
                className={getCanvasCursor()}
                onMouseEnter={() => setIsMouseOnCanvas(true)}
                onMouseLeave={() => setIsMouseOnCanvas(false)}
              />
            </div>
            {isMagnifierVisible && (
              <div
                style={{ position: 'fixed', top: magnifierPos.y, left: magnifierPos.x, width: MAGNIFIER_SIZE, height: MAGNIFIER_SIZE, border: '2px solid #4096ff', borderRadius: '50%', boxShadow: '0 5px 15px rgba(0,0,0,0.3)', cursor: 'move', overflow: 'hidden', }}
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDraggingState({ type: 'magnifier-drag', startMousePos: { x: e.clientX, y: e.clientY }, offset: { x: e.clientX - magnifierPos.x, y: e.clientY - magnifierPos.y }});
                }}
              >
                <canvas ref={magnifierCanvasRef} width={MAGNIFIER_SIZE} height={MAGNIFIER_SIZE} style={{ cursor: 'none' }} />
              </div>
            )}
          </Content>
        </Layout>
        <div className="resizer-horizontal" onMouseDown={() => setIsResizingInspector(true)} style={{ display: isInspectorVisible ? 'flex' : 'none' }} />
        <Sider width={isInspectorVisible ? inspectorWidth : 0} className="unified-inspector-sider" theme="light" collapsible collapsed={!isInspectorVisible} trigger={null} collapsedWidth={0}>
          {!isInspectorVisible && (
            <Tooltip title={t.showPanel} placement="left">
              <Button className="show-inspector-handle" icon={<FontAwesomeIcon icon={faChevronLeft} />} onClick={() => setIsInspectorVisible(true)}/>
            </Tooltip>
          )}
          <Tabs defaultActiveKey="1" className="inspector-tabs" tabBarExtraContent={<Tooltip title={t.hidePanel}><Button type="text" icon={<FontAwesomeIcon icon={faChevronRight} />} onClick={() => setIsInspectorVisible(false)} /></Tooltip>}>
            <TabPane tab={<Tooltip title={t.annotations} placement="bottom"><FontAwesomeIcon icon={faList} /></Tooltip>} key="1" disabled={disabledUI}>
              {renderAnnotationsPanel()}
            </TabPane>
            <TabPane tab={<Tooltip title={t.rawData} placement="bottom"><FontAwesomeIcon icon={faDatabase} /></Tooltip>} key="2" disabled={disabledUI}>
              {renderRawDataPanel()}
            </TabPane>
            <TabPane tab={<Tooltip title={t.classManagement} placement="bottom"><FontAwesomeIcon icon={faBook} /></Tooltip>} key="3" disabled={disabledUI}>
              {renderManagementPanel()}
            </TabPane>
            <TabPane tab={<Tooltip title={t.knowledgeGraph} placement="bottom"><FontAwesomeIcon icon={faProjectDiagram} /></Tooltip>} key="kg" disabled={!hasWorkspace || disabledUI || activeMode !== 'box'}>
              {renderKgPanel()}
            </TabPane>
            <TabPane tab={<Tooltip title={t.annotationHistory} placement="bottom"><FontAwesomeIcon icon={faHistory} /></Tooltip>} key="4" disabled={disabledUI}>
              <div className="tab-pane-content" style={{ padding: '8px', gap: '8px' }}>
                <div className="history-list-container">
                  <List
                    size="small"
                    dataSource={[...(operationHistory[currentIndex] || [])].reverse()}
                    renderItem={(op, index) => (
                      <List.Item style={{ padding: '4px 8px' }}>
                        <Text ellipsis title={op.description}>
                          {`${(operationHistory[currentIndex] || []).length - index}. ${op.description}`}
                        </Text>
                      </List.Item>
                    )}
                    locale={{ emptyText: <Text type="secondary">{t.noHistory}</Text> }}
                  />
                </div>
              </div>
            </TabPane>
            <TabPane tab={<Tooltip title={t.settings} placement="bottom"><FontAwesomeIcon icon={faCog} /></Tooltip>} key="5" disabled={disabledUI}>
              <div className="tab-pane-content">
                <Form layout="vertical">
                  <Title level={5}>{t.viewSettings}</Title>
                  <Form.Item label={t.category}>
                    <Select value={mask_currentCategory} onChange={setMask_currentCategory} disabled={!hasWorkspace || mask_categories.length === 0} placeholder={t.noCategoriesFound}>
                      {mask_categories.map((cat, index) => <Option key={cat} value={cat}> <Space> <div style={{ width: '14px', height: '14px', backgroundColor: mask_categoryColors[cat] || '#ccc', borderRadius: '3px' }} /> {`[${index}] ${cat}`} </Space> </Option>)}
                    </Select>
                  </Form.Item>
                  <Form.Item label={t.lineWidth}><InputNumber min={1} max={50} value={mask_currentLineWidth} onChange={(v) => setMask_currentLineWidth(v || 1)} style={{ width: '100%' }} disabled={!hasWorkspace} /></Form.Item>
                  <Form.Item label={t.toggleCategoryInBox} valuePropName="checked"><Switch checked={mask_showCategoryInBox} onChange={setMask_showCategoryInBox} /></Form.Item>
                  <Divider />
                  <Title level={5}>{t.regionDelete}</Title>
                  <Form.Item label="Region Delete Mode"><Radio.Group onChange={(e: RadioChangeEvent) => setRegionDeleteMode(e.target.value)} value={regionDeleteMode} disabled={!hasWorkspace}><Radio.Button value="contain">{t.fullyContained}</Radio.Button><Radio.Button value="intersect">{t.intersecting}</Radio.Button></Radio.Group></Form.Item>
                  <Divider />
                  <Form.Item><Button danger icon={<FontAwesomeIcon icon={faEraser} />} onClick={handleClearAnnotations_Mask} block disabled={!hasWorkspace || localAnnotations.length === 0}>{t.clearAnnotationsButton}</Button></Form.Item>
                </Form>
              </div>
            </TabPane>
          </Tabs>
        </Sider>
      </Layout>
    </Layout>
  );
};

export default Annotation;
