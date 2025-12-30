const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {

  /* ================= FILE OPERATIONS ================= */

  selectFile: () => ipcRenderer.invoke('select-file'),

  startUpload: (data) =>
    ipcRenderer.invoke('start-upload', data),

  onUploadProgress: (callback) => {
    const listener = (_, data) => callback(data);
    ipcRenderer.on('upload-progress', listener);
    return () => ipcRenderer.removeListener('upload-progress', listener);
  },

  onUploadComplete: (callback) => {
    const listener = (_, data) => callback(data);
    ipcRenderer.on('upload-complete', listener);
    return () => ipcRenderer.removeListener('upload-complete', listener);
  },

  onUploadError: (callback) => {
    const listener = (_, data) => callback(data);
    ipcRenderer.on('upload-error', listener);
    return () => ipcRenderer.removeListener('upload-error', listener);
  },

  /* ================= AUTH ================= */

  auth: {
    signup: ({ email, password, fullName }) =>
      ipcRenderer.invoke('auth-signup', { email, password, fullName }),

    login: ({ email, password }) =>
      ipcRenderer.invoke('auth-login', { email, password }),

    logout: () =>
      ipcRenderer.invoke('auth-logout'),

    getUser: () =>
      ipcRenderer.invoke('auth-get-user'),

    updateProfile: ({ fullName }) =>
      ipcRenderer.invoke('auth-update-profile', { fullName })
  },

  /* ================= DATABASE ================= */

  db: {
    getFolders: () =>
      ipcRenderer.invoke('db-get-folders'),

    createFolder: ({ name }) =>
      ipcRenderer.invoke('db-create-folder', { name }),

    deleteFolder: ({ id }) =>
      ipcRenderer.invoke('db-delete-folder', { id }),

    getFiles: () =>
      ipcRenderer.invoke('db-get-files'),

    createFile: ({ fileData }) =>
      ipcRenderer.invoke('db-create-file', { fileData }),

    deleteFile: ({ id }) =>
      ipcRenderer.invoke('db-delete-file', { id })
  }
});
