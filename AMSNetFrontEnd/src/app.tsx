// FILE: src/app.tsx
import Footer from '@/components/Footer';
import { getLoginUserUsingGet } from '@/services/backend/userController';
import { FolderOpenOutlined, GlobalOutlined, SaveOutlined } from '@ant-design/icons';
import type { RunTimeLayoutConfig } from '@umijs/max';
import { history, useModel } from '@umijs/max';
import { Button, Modal, Progress, Space, Tooltip, message } from 'antd';
import React, { useEffect, useRef, useState } from 'react';
import defaultSettings from '../config/defaultSettings';
import { AvatarDropdown } from './components/RightContent/AvatarDropdown';
import { workspaceServiceAnnotation as workspaceService } from '@/models/workspaceServiceAnnotation';
import { requestConfig } from './requestConfig';


const loginPath = '/user/login';

/**
 * @description Global Workspace Uploader, integrated with the unified annotation model.
 */
const GlobalUploader: React.FC = () => {
  const { setImageKeys, setCurrentIndex, clearAllDirtyData, isAppBusy, setAppBusy } = useModel('annotationStore');
  const [isIndexing, setIsIndexing] = useState(false);
  const [progress, setProgress] = useState({ loaded: 0, total: 1 });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) {
      return;
    }

    if (isAppBusy) {
      message.warning("Application is busy, please try again later.");
      return;
    }

    setAppBusy(true); // Lock the app
    setIsIndexing(true);
    setProgress({ loaded: 0, total: files.length });
    message.loading({ content: "Indexing folder...", key: 'global-upload', duration: 0 });

    try {
      const workspaceInfo = await workspaceService.initializeSourceWorkspace(Array.from(files), (p) => {
        setProgress(p);
      });

      setImageKeys(workspaceInfo.imageKeys);
      setCurrentIndex(0); // Use the unified index
      clearAllDirtyData();
      await workspaceService.saveLastIndex(0); // Use the unified index saving method

      message.success({ content: `Workspace loaded successfully with ${workspaceInfo.imageKeys.length} images!`, key: 'global-upload', duration: 3 });

    } catch (error: any) {
      console.error("Failed to initialize workspace:", error);
      message.error({ content: `Failed to initialize workspace: ${error.message}`, key: 'global-upload', duration: 5 });
    } finally {
      setIsIndexing(false);
      setAppBusy(false); // Unlock the app
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const triggerFileUpload = () => {
    fileInputRef.current?.click();
  };

  return (
    <>
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileSelect}
        style={{ display: 'none' }}
        // @ts-ignore
        webkitdirectory="true"
        directory="true"
      />
      <Tooltip title="Open a new source folder">
        <Button icon={<FolderOpenOutlined />} onClick={triggerFileUpload} loading={isIndexing} disabled={isAppBusy}>
          Open Folder
        </Button>
      </Tooltip>
      <Modal
        title="Processing Files..."
        open={isIndexing}
        closable={false}
        footer={null}
        centered
      >
        <Progress percent={Math.round((progress.loaded / progress.total) * 100)} />
        <p style={{ textAlign: 'center', marginTop: '1rem' }}>{`Indexing files: ${progress.loaded} / ${progress.total}`}</p>
      </Modal>
    </>
  );
};


/**
 * @description Global Workspace Saver, integrated with the unified annotation model.
 */
const WorkspaceSaver: React.FC = () => {
  const { imageKeys, box_dirtyYolo, box_dirtyJson, mask_allImageAnnotations, isAppBusy, setAppBusy } = useModel('annotationStore');
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async () => {
    if (imageKeys.length === 0) {
      message.warning("No active workspace to save.");
      return;
    }
    if (isAppBusy) {
      message.warning("Application is busy, please try again later.");
      return;
    }

    setAppBusy(true); // Lock the app
    setIsSaving(true);
    message.loading({ content: "Packaging workspace...", key: 'workspace-save', duration: 0 });
    try {
      const success = await workspaceService.saveWorkspace({
        yolo: box_dirtyYolo, // Use the new state variable name
        json: box_dirtyJson, // Use the new state variable name
        mask: mask_allImageAnnotations
      });
      if (success) {
        message.success({ content: 'Workspace successfully packaged as a ZIP file!', key: 'workspace-save', duration: 3 });
      } else {
        message.info({ content: 'Save operation was cancelled.', key: 'workspace-save', duration: 3 });
      }
    } catch (error: any) {
      console.error("Failed to save workspace:", error);
      message.error({ content: `Save failed: ${error.message}`, key: 'workspace-save', duration: 5 });
    } finally {
      setIsSaving(false);
      setAppBusy(false); // Unlock the app
    }
  };

  return (
    <Tooltip title="Package all changes into a ZIP file for download">
      <Button type="primary" icon={<SaveOutlined />} onClick={handleSave} loading={isSaving} disabled={isAppBusy}>
        Save Workspace
      </Button>
    </Tooltip>
  );
};


/**
 * @description Language switcher component
 */
const LanguageSwitcher: React.FC = () => {
  const { initialState, setInitialState } = useModel('@@initialState');
  const currentLanguage = initialState?.language || 'en';
  const toggleLanguage = () => {
    const newLanguage = currentLanguage === 'zh' ? 'en' : 'zh';
    localStorage.setItem('language', newLanguage);
    setInitialState((prevState) => ({ ...prevState, language: newLanguage }));
    // Fire a global event that components can listen to
    window.dispatchEvent(new CustomEvent('languageChange', { detail: { language: newLanguage } }));
  };
  return (
    <Button type="primary" icon={<GlobalOutlined />} onClick={toggleLanguage} ghost>
      {currentLanguage === 'zh' ? '中文' : 'EN'}
    </Button>
  );
};


/** @see  https://umijs.org/zh-CN/plugins/plugin-initial-state */
export async function getInitialState(): Promise<{
  currentUser?: API.LoginUserVO;
  language?: string;
}> {
  const savedLanguage = localStorage.getItem('language') || 'en';
  const initialState: { currentUser?: API.LoginUserVO, language?: string } = { currentUser: undefined, language: savedLanguage };

  if (history.location.pathname !== loginPath) {
    try {
      const res = await getLoginUserUsingGet();
      initialState.currentUser = res.data;
    } catch (error) {
      history.push(loginPath);
    }
  }
  return initialState;
}

const AppStartupLogic: React.FC = () => {
  const { setImageKeys, setCurrentIndex, setAppBusy } = useModel('annotationStore');

  useEffect(() => {
    const tryRestore = async () => {
      setAppBusy(true); // Lock the app
      try {
        const restored = await workspaceService.restoreWorkspace();
        if (restored) {
          setImageKeys(restored.imageKeys);
          setCurrentIndex(restored.lastIndex); // Use the unified index
          message.success(`Restored the last workspace with ${restored.imageKeys.length} images.`);
        }
      } catch (e) {
        console.error("Failed to restore workspace", e);
        message.error("Failed to restore the last workspace.");
      } finally {
        setAppBusy(false); // Unlock the app
      }
    };
    tryRestore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setImageKeys, setCurrentIndex, setAppBusy]);

  return null;
}

/**
 * @description UmiJS runtime layout configuration
 */
export const layout: RunTimeLayoutConfig = ({ initialState }) => {
  return {
    rightContentRender: (): React.ReactNode => (
      <Space size="middle">
        <GlobalUploader />
        <WorkspaceSaver />
        <LanguageSwitcher />
        <AvatarDropdown />
      </Space>
    ),
    footerRender: () => <Footer />,
    waterMarkProps: {
      content: initialState?.currentUser?.userName,
    },
    childrenRender: (children): React.ReactNode => {
      return (
        <>
          <AppStartupLogic />
          {children}
        </>
      )
    },
    menuHeaderRender: undefined,
    ...defaultSettings,
  };
};

export const request = requestConfig;

/**
 * @description Global language change event system
 */
window.appLanguage = {
  getCurrentLanguage: () => localStorage.getItem('language') || 'en',
  subscribeToLanguageChange: (callback) => {
    const handler = (event: Event) => {
      const customEvent = event as CustomEvent<{ language: string }>;
      callback(customEvent.detail.language);
    };
    window.addEventListener('languageChange', handler);
    return () => { window.removeEventListener('languageChange', handler); };
  }
};

declare global {
  interface FileSystemHandle {
    readonly kind: 'file' | 'directory';
    readonly name: string;
    isSameEntry(other: FileSystemHandle): Promise<boolean>;
    queryPermission(descriptor?: FileSystemHandlePermissionDescriptor): Promise<PermissionState>;
    requestPermission(descriptor?: FileSystemHandlePermissionDescriptor): Promise<PermissionState>;
  }

  interface FileSystemFileHandle extends FileSystemHandle {
    readonly kind: 'file';
    getFile(): Promise<File>;
    createWritable(options?: FileSystemCreateWritableOptions): Promise<FileSystemWritableFileStream>;
  }

  interface FileSystemDirectoryHandle extends FileSystemHandle {
    readonly kind: 'directory';
    getDirectoryHandle(name: string, options?: FileSystemGetDirectoryOptions): Promise<FileSystemDirectoryHandle>;
    getFileHandle(name: string, options?: FileSystemGetFileOptions): Promise<FileSystemFileHandle>;
    removeEntry(name: string, options?: FileSystemRemoveOptions): Promise<void>;
    resolve(possibleDescendant: FileSystemHandle): Promise<string[] | null>;
    keys(): AsyncIterableIterator<string>;
    values(): AsyncIterableIterator<FileSystemHandle>;
    entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
    [Symbol.asyncIterator](): AsyncIterableIterator<[string, FileSystemHandle]>;
  }

  interface Window {
    appLanguage: {
      getCurrentLanguage: () => string;
      subscribeToLanguageChange: (cb: (lang: string) => void) => () => void;
    };
    showDirectoryPicker(options?: DirectoryPickerOptions): Promise<FileSystemDirectoryHandle>;
  }

  interface FileSystemHandlePermissionDescriptor {
    mode?: 'read' | 'readwrite';
  }

  interface FileSystemCreateWritableOptions {
    keepExistingData?: boolean;
  }

  interface FileSystemGetDirectoryOptions {
    create?: boolean;
  }

  interface FileSystemGetFileOptions {
    create?: boolean;
  }

  interface FileSystemRemoveOptions {
    recursive?: boolean;
  }

  interface DirectoryPickerOptions {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos' | FileSystemHandle;
  }

  interface FileSystemWritableFileStream extends WritableStream {
    seek(position: number): Promise<void>;
    truncate(size: number): Promise<void>;
  }
}
