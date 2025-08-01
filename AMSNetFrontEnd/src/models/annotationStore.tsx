// FILE: src/pages/Annotation/annotationStore.tsx
import { useState } from 'react';
import {
  ClassInfo as BoxClassInfo,
  initialIndexClassColorMap as initialBoxClassMap,
  jsonNameColorMap,
  defaultCategoryColors,
  ImageAnnotationData,
  AnnotationOperation, // <-- 引入新的统一操作类型
} from '@/pages/Annotation/constants';

const rgbaToHex = (rgba: string): string => {
  if (!rgba) return '#000000';
  if (rgba.startsWith('#')) return rgba;
  const parts = rgba.match(/(\d+(\.\d+)?)/g);
  if (!parts || parts.length < 3) return '#000000';
  const r = parseInt(parts[0], 10);
  const g = parseInt(parts[1], 10);
  const b = parseInt(parts[2], 10);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1).padStart(6, '0')}`;
};

const initialMaskCategoryHexColors = Object.entries(defaultCategoryColors).reduce(
    (acc, [key, value]) => {
      acc[key] = rgbaToHex(value);
      return acc;
    },
    {} as { [key: string]: string },
);

const initialKgComponentMap: { [key: string]: { color: string } } = Object.entries(jsonNameColorMap).reduce(
    (acc, [key, value]) => {
      acc[key] = { color: value };
      return acc;
    },
    {} as { [key: string]: { color: string } },
);

/**
 * @description
 * 统一的全局数据仓库 (Unified Global Data Store)
 *
 * 该 Store 负责管理整个应用中与标注相关的共享状态。
 *
 * 设计原则:
 * 1. 源数据分离: 所有源数据通过 `workspaceServiceAnnotation` 访问。
 * 2. 脏数据缓存: `box_dirtyJson` 作为整个会话的 "脏数据缓存"。
 * 3. 统一索引: `currentIndex` 是全局共享的指针。
 * 4. 全局锁: `isAppBusy` 用于防止异步操作的竞态条件。
 */
export default function useAnnotationModel() {
  // ===================================================================
  // Workspace & 共享状态
  // ===================================================================
  const [activeMode, setActiveMode] = useState<'box' | 'mask'>('box');
  const [imageKeys, setImageKeys] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [isAppBusy, setAppBusy] = useState<boolean>(false);

  // ===================================================================
  // Box (框标注) 模式状态
  // ===================================================================
  const [box_classMap, setBox_classMap] = useState<{ [key: number]: BoxClassInfo }>(initialBoxClassMap);
  // 移除了 box_dirtyYolo, 因为它现在是派生数据
  const [box_dirtyJson, setBox_dirtyJson] = useState<{ [imageKey: string]: string }>({});
  const [box_kgComponentMap, setBox_kgComponentMap] = useState<{ [key: string]: { color: string } }>(initialKgComponentMap);
  const [box_kgTypeMap, setBox_kgTypeMap] = useState<string[]>(['buildingBlocks', 'constants']);

  // ===================================================================
  // Mask (分割标注) 模式状态
  // ===================================================================
  const [mask_allImageAnnotations, setMask_allImageAnnotations] = useState<{ [imageName: string]: ImageAnnotationData }>({});
  const [mask_categories, setMask_categories] = useState<string[]>(Object.keys(defaultCategoryColors));
  const [mask_categoryColors, setMask_categoryColors] = useState<{ [key: string]: string }>(initialMaskCategoryHexColors);
  const [mask_selectedAnnotationId, setMask_selectedAnnotationId] = useState<string | null>(null);

  // ===================================================================
  // 统一的历史记录状态 (Unified History State)
  // ===================================================================
  // --- 修改: History state 现在使用统一的 AnnotationOperation ---
  const [operationHistory, setOperationHistory] = useState<{ [key: number]: AnnotationOperation[] }>({});
  // --- 修改: Redo history 现在存储的是完整的操作对象，包含了用于重做的目标JSON状态 ---
  const [redoHistory, setRedoHistory] = useState<{ [key: number]: (AnnotationOperation & { currentJsonContent: string | null })[] }>({});


  const clearAllDirtyData = () => {
    // 清理 Box 模式数据
    setBox_dirtyJson({});
    setBox_kgComponentMap(initialKgComponentMap);
    setBox_kgTypeMap(['buildingBlocks', 'constants']);

    // 清理 Mask 模式数据
    setMask_allImageAnnotations({});
    setMask_selectedAnnotationId(null);

    // 清理统一的历史记录
    setOperationHistory({});
    setRedoHistory({});
  };

  return {
    // Workspace & Shared Exports
    activeMode, setActiveMode,
    imageKeys, setImageKeys,
    currentIndex, setCurrentIndex,
    isAppBusy, setAppBusy,
    clearAllDirtyData,

    // Box Mode Exports
    box_classMap, setBox_classMap,
    box_dirtyJson, setBox_dirtyJson, // 仍然需要这个来跟踪内存中的未保存更改
    box_kgComponentMap, setBox_kgComponentMap,
    box_kgTypeMap, setBox_kgTypeMap,

    // Mask Mode Exports
    mask_allImageAnnotations, setMask_allImageAnnotations,
    mask_categories, setMask_categories,
    mask_categoryColors, setMask_categoryColors,
    mask_selectedAnnotationId, setMask_selectedAnnotationId,

    // Unified History Exports
    operationHistory, setOperationHistory,
    redoHistory, setRedoHistory,
  };
}
