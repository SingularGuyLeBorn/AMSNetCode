// FILE: src/pages/Annotation/constants.tsx

// ===================================================================
// 统一 API 类型定义 (Unified API Type Definitions)
// ===================================================================

export interface ApiKeyPoint {
  id: number;
  net: string;
  type: string;
  x: number;
  y: number;
  port_id: number;
}

export interface ApiSegment {
  src_key_point_id: number;
  dst_key_point_id: number;
}

export interface ApiComponent {
  b: number; // bottom
  l: number; // left
  r: number; // right
  t: number; // top
  type: string;
  name?: string; // name 字段是可选的
  [key: string]: any;
}

export interface ApiResponse {
  key_points?: ApiKeyPoint[];
  segments?: ApiSegment[];
  cpnts?: ApiComponent[];
  netlist_scs?: string;
  netlist_cdl?: string;
  local?: { [key: string]: { [key: string]: string[] } };
  global?: { [key: string]: any };
  [key: string]: any;
}

// ===================================================================
// 统一操作历史类型定义 (Unified Operation History Type Definition)
// ===================================================================

export type AnnotationOperation = {
  // 操作类型，用于可能的逻辑分支（虽然撤销/重做是统一的）
  type: 'draw' | 'delete' | 'modify' | 'move' | 'stain' | 'clear' | 'ai_annotate' | 'json_change';
  // 在执行操作时生成的可读描述，用于UI展示
  description: string;
  // 操作之前的完整JSON内容，用于撤销
  previousJsonContent: string | null;
};


// ===================================================================
// Box (框标注) 模式类型定义
// ===================================================================

export interface ClassInfo {
  label: string;
  color: string;
}

// ===================================================================
// Mask (分割标注) 模式类型定义
// ===================================================================

export type Point = { x: number; y: number };

export interface BaseAnnotation {
  id: string;
  category: string;
  color: string;
}

export interface ViewBoxAnnotation extends BaseAnnotation {
  x: number;
  y: number;
  width: number;
  height: number;
  sourceLineWidth: number;
}

export interface ViewDiagonalAnnotation extends BaseAnnotation {
  points: [Point, Point];
  thickness: number;
}

export type ViewAnnotation = ViewBoxAnnotation | ViewDiagonalAnnotation;

export type ImageAnnotationData = {
  viewAnnotations: ViewAnnotation[];
  apiJson: ApiResponse;
};

// ===================================================================
// 统一常量 (Unified Constants)
// ===================================================================

export const initialIndexClassColorMap: { [key: number]: ClassInfo } = {
  0: { label: 'capacitor', color: '#ff0000' }, 1: { label: 'pmos', color: '#00ff00' },
  2: { label: 'nmos', color: '#0000ff' }, 3: { label: 'vdd', color: '#ffff00' },
  4: { label: 'gnd', color: '#ff00ff' }, 5: { label: 'nmos-cross', color: '#00ffff' },
  6: { label: 'current', color: '#800000' }, 7: { label: 'cross-line-curved', color: '#008000' },
  8: { label: 'port', color: '#000080' }, 9: { label: 'resistor', color: '#808000' },
  10: { label: 'npn', color: '#808080' }, 11: { label: 'inductor', color: '#008080' },
  12: { label: 'Box_ic', color: '#c0c0c0' }, 13: { label: 'single-end-amp', color: '#808080' },
  14: { label: 'diode', color: '#ff6600' }, 15: { label: 'voltage', color: '#ffcc00' },
  16: { label: 'switch', color: '#ccff00' }, 17: { label: 'pnp', color: '#00ffcc' },
  18: { label: 'nmos-bulk', color: '#00ccff' }, 19: { label: 'voltage-lines', color: '#6600ff' },
  20: { label: 'pmos-bulk', color: '#cc00ff' }, 21: { label: 'pmos-cross', color: '#ff00cc' },
  22: { label: 'switch-3', color: '#ff9999' }, 23: { label: 'single-input-single-end-amp', color: '#99ff99' },
  24: { label: 'diff-amp', color: '#9999ff' }, 25: { label: 'resistor2_3', color: '#ffff99' },
  26: { label: 'antenna', color: '#99ffcc' }, 27: { label: 'inductor-3', color: '#cc99ff' },
  28: { label: 'npn-cross', color: '#ff99cc' }, 29: { label: 'capacitor-3', color: '#ffcc99' },
  30: { label: 'pnp-cross', color: '#ccff99' }, 31: { label: 'black-dot', color: '#99ccff' },
};

export const jsonNameColorMap: { [key: string]: string } = {
  'opamp': '#FFDDC1', 'resistor': '#C1FFD7', 'capacitor': '#C1D4FF', 'switch': '#F0C1FF',
  'common_source_unloaded': '#FFC1C1', 'common_gate_unloaded': '#FFEAC1',
  'source_follower_unloaded': '#E0FFC1', 'common_source': '#C1FFE5',
  'common_gate': '#C1E0FF', 'source_follower': '#D4C1FF',
  'cascode_unloaded': '#F0C1FF', 'cascode': '#FFC1E0',
  'differential_pair': '#C1FFD4', 'current_mirror': '#D4C1FF',
  'current_source': '#FFD4C1', 'load': '#C1FFD4',
};

export const defaultCategoryColors: { [key: string]: string } = {
  'capacitor': 'rgba(255, 159, 64, 0.4)', 'pmos': 'rgba(255, 99, 132, 0.4)',
  'nmos': 'rgba(54, 162, 235, 0.4)', 'vdd': 'rgba(255, 206, 86, 0.4)',
  'gnd': 'rgba(75, 192, 192, 0.4)', 'port': 'rgba(153, 102, 255, 0.4)',
  'resistor': 'rgba(201, 203, 207, 0.4)', 'inductor': 'rgba(255, 99, 71, 0.4)',
  'diode': 'rgba(46, 204, 113, 0.4)', 'net1': 'rgba(255, 99, 132, 0.6)',
  'net2': 'rgba(54, 162, 235, 0.6)', 'net3': 'rgba(255, 206, 86, 0.6)',
  'net4': 'rgba(75, 192, 192, 0.6)', 'net5': 'rgba(153, 102, 255, 0.6)',
  'net6': 'rgba(255, 159, 64, 0.6)', 'unknown_net': 'rgba(128, 128, 128, 0.6)',
  'default': 'rgba(180, 180, 180, 0.4)',
};

// ===================================================================
// 统一翻译文本 (Unified Translations)
// ===================================================================

export interface TranslationSet {
  [key: string]: string;
}

export const translations: { [key: string]: TranslationSet } = {
  zh: {
    // 通用界面
    uploadFolder: '上传文件夹',
    undo: '撤销',
    redo: '重做',
    previous: '上一张',
    next: '下一张',
    currentImage: "当前:",
    noImages: "请先上传文件夹",
    hidePanel: '隐藏面板',
    showPanel: '显示面板',
    rawData: '原始数据',
    fileExplorer: '文件浏览器',
    searchFiles: '搜索文件...',
    showExplorer: '显示文件浏览器',
    hideExplorer: '隐藏文件浏览器',

    // 工具栏 & 操作
    selectTool: "选择/移动",
    magnifier: '放大镜',
    drawingMode: '绘制矩形框',
    diagonalTool: '绘制线段',
    coloringMode: '知识图谱染色',
    deleteTool: '逐个删除',
    deleteBox: '删除框',
    regionDelete: '区域删除',
    fullyContained:'全包删除',
    intersecting:'接触删除',
    aiAnnotation: 'AI 自动标注',

    // 标注面板 & 列表
    annotations: '标注列表',
    noAnnotations: "当前图片无标注",
    deleteAnnotationTooltip: '删除此标注',

    // 设置 & 管理面板
    settings: '设置',
    classManagement: '类别管理',
    componentManagement: '组件管理',
    typeManagement: '类型管理',
    knowledgeGraph: '知识图谱',

    // 通用消息与标签
    operationSuccessful: "操作成功",
    noUndoOperations: "没有可撤销的操作",
    noRedoOperations: "没有可重做的的操作",
    aiAnnotating: 'AI 标注中...',
    aiFailed: "AI标注失败",
    category: '标注类别',
    confirmDelete: '确认删除',
    cancel: '取消',
    annotationHistory: '标注历史',
    noHistory: '没有历史记录',

    // 历史记录描述 (这些现在是动态生成的，但保留一些基础模板)
    opDrawBox: '绘制框: %s',
    opDrawLine: '绘制线: %s',
    opDelete: '删除标注',
    opModify: '修改标注',
    opClear: '清空所有标注',
    opAi: 'AI 自动标注',
    opStain: '染色: %s',
    opJson: 'JSON变更',
    opMove: '移动/缩放',

    // 框标注 (Box Mode) 特定
    chooseJsonName: '选择或创建组件',
    chooseJsonType: '选择或创建类型',
    addClass: '新增类别',
    importClasses: '导入类别',
    exportClasses: '导出类别',
    className: '类别名称',
    globalDeleteConfirmTitle: '全局删除类别 “%s”?',
    globalDeleteConfirmContent: '此操作将遍历工作区中的【所有图片】，并永久删除与此类别关联的所有标注。此操作无法撤销。',
    globalRenameConfirmTitle: '全局重命名类别?',
    globalRenameConfirmContent: '确认将类别 “%s” 重命名为 “%s” 吗？此操作将更新【所有图片】中的相关标注。',
    classDeleted: '类别 %s 已删除',
    addComponent: '添加组件',
    newComponentName: '新组件名称',
    componentName: '组件名称',
    deleteComponentConfirmTitle: '确认删除组件 %s?',
    deleteComponentConfirmContent: '此操作不可恢复。',
    componentDeleted: '组件 %s 已删除',
    componentAdded: '组件 %s 已自动添加',
    addType: '添加类型',
    newTypeName: '新类型名称',
    typeName: '类型名称',
    deleteTypeConfirmTitle: '确认删除类型 %s?',
    deleteTypeConfirmContent: '此操作不可恢复。',
    typeDeleted: '类型 %s 已删除',
    typeAdded: '类型 %s 已自动添加',

    // 知识图谱 (KG) 特定
    kgAutoSync: '知识图谱属性',
    kgCircuitName: '电路名称',
    kgStatus: '同步状态',
    kgSyncing: '同步中...',
    kgSaving: '正在保存...',
    kgSyncSuccess: '同步成功',
    kgSyncFail: '同步失败',
    kgNodeNotFound: '未找到该电路节点。',
    kgNodeFound: '已找到节点，属性已加载。',
    kgDetails: '电路详情',
    noDetails: '无详情',
    nodeProperties: '节点属性',
    addProperty: '添加属性',
    propKey: '属性名 (Key)',
    propValue: '属性值 (Value)',
    kgChat: 'AI 对话',
    kgChatPlaceholder: '请向 AI 描述您的电路...',
    kgChatSend: '发送',
    kgChatApply: '应用此属性',
    kgChatAITyping: 'AI 正在思考...',

    // 分割/线段 (Mask/Line) 特定
    rectTool: '矩形工具',
    lineWidth: '线宽/厚度',
    toggleCategoryInBox: '框内显示类别名',
    clearAnnotationsButton: '清空当前标注',
    thicknessLabel: "厚度",
    noCategoriesFound: "未找到类别",
    viewSettings: '视图设置',
    shapeRect: '矩形',
    shapeDiag: '线段',
  },
  en: {
    // General UI
    uploadFolder: 'Upload Folder',
    undo: 'Undo',
    redo: 'Redo',
    previous: 'Previous',
    next: 'Next',
    currentImage: "Current:",
    noImages: "Please upload a folder first",
    hidePanel: 'Hide Panel',
    showPanel: 'Show Panel',
    rawData: 'Raw Data',
    fileExplorer: 'File Explorer',
    searchFiles: 'Search files...',
    showExplorer: 'Show File Explorer',
    hideExplorer: 'Hide File Explorer',

    // Toolbar & Actions
    selectTool: "Select/Move",
    magnifier: 'Magnifier',
    drawingMode: 'Draw Rectangle',
    diagonalTool: 'Draw Line',
    coloringMode: 'KG Stain',
    deleteTool: 'Delete One by One',
    deleteBox: 'Delete Box',
    regionDelete: 'Region Delete',
    fullyContained:'Fully Contained',
    intersecting:'Intersecting',
    aiAnnotation: 'AI Auto-Annotation',

    // Annotation Panel & List
    annotations: 'Annotations',
    noAnnotations: "No annotations for this image",
    deleteAnnotationTooltip: 'Delete this annotation',

    // Settings & Management Panels
    settings: 'Settings',
    classManagement: 'Class Management',
    componentManagement: 'Component Management',
    typeManagement: 'Type Management',
    knowledgeGraph: 'Knowledge Graph',

    // General Messages & Labels
    operationSuccessful: "Operation successful",
    noUndoOperations: "No operations to undo",
    noRedoOperations: "No operations to redo",
    aiAnnotating: 'AI Annotating...',
    aiFailed: "AI Annotation Failed",
    category: 'Category',
    confirmDelete: 'Confirm Delete',
    cancel: 'Cancel',
    annotationHistory: 'Annotation History',
    noHistory: 'No History',

    // History Descriptions
    opDrawBox: 'Draw Box: %s',
    opDrawLine: 'Draw Line: %s',
    opDelete: 'Delete Annotation',
    opModify: 'Modify Annotation',
    opClear: 'Clear All Annotations',
    opAi: 'AI Auto-Annotation',
    opStain: 'Stain: %s',
    opJson: 'JSON Change',
    opMove: 'Move/Resize',

    // Box Mode Specific
    chooseJsonName: 'Choose or Create Component',
    chooseJsonType: 'Choose or Create Type',
    addClass: 'Add Class',
    importClasses: 'Import Classes',
    exportClasses: 'Export Classes',
    className: 'Class Name',
    globalDeleteConfirmTitle: 'Globally delete class "%s"?',
    globalDeleteConfirmContent: 'This will iterate through ALL images in the workspace and permanently delete all annotations associated with this class. This action cannot be undone.',
    globalRenameConfirmTitle: 'Globally rename class?',
    globalRenameConfirmContent: 'Are you sure you want to rename class "%s" to "%s"? This will update all associated annotations in ALL images.',
    classDeleted: 'Class %s has been deleted',
    addComponent: 'Add Component',
    newComponentName: 'New Component Name',
    componentName: 'Component Name',
    deleteComponentConfirmTitle: 'Confirm deletion of component %s?',
    deleteComponentConfirmContent: 'This action cannot be undone.',
    componentDeleted: 'Component %s has been deleted',
    componentAdded: 'Component %s has been auto-added',
    addType: 'Add Type',
    newTypeName: 'New Type Name',
    typeName: 'Type Name',
    deleteTypeConfirmTitle: 'Confirm deletion of type %s?',
    deleteTypeConfirmContent: 'This action cannot be undone.',
    typeDeleted: 'Type %s has been deleted',
    typeAdded: 'Type %s has been auto-added',

    // Knowledge Graph (KG) Specific
    kgAutoSync: 'KG Properties',
    kgCircuitName: 'Circuit Name',
    kgStatus: 'Sync Status',
    kgSyncing: 'Syncing...',
    kgSaving: 'Saving...',
    kgSyncSuccess: 'Sync successful',
    kgSyncFail: 'Sync failed',
    kgNodeNotFound: 'Node not found in KG.',
    kgNodeFound: 'Node found, properties loaded.',
    kgDetails: 'Circuit Details',
    noDetails: 'No details',
    nodeProperties: 'Node Properties',
    addProperty: 'Add Property',
    propKey: 'Property Key',
    propValue: 'Property Value',
    kgChat: 'Chat with AI',
    kgChatPlaceholder: 'Describe your circuit to the AI...',
    kgChatSend: 'Send',
    kgChatApply: 'Apply these properties',
    kgChatAITyping: 'AI is thinking...',

    // Mask/Line Mode Specific
    rectTool: 'Rectangle Tool',
    lineWidth: 'Line Width/Thickness',
    toggleCategoryInBox: 'Show Category in Box',
    clearAnnotationsButton: 'Clear Current Annotations',
    thicknessLabel: "Thickness",
    noCategoriesFound: "No categories found",
    viewSettings: 'View Settings',
    shapeRect: 'Rectangle',
    shapeDiag: 'Line',
  },
};
