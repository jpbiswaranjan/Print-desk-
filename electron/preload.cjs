const { contextBridge, ipcRenderer } = require('electron');

function readBackendUrlArg() {
  const prefix = '--printdesk-backend-url=';
  for (const arg of process.argv || []) {
    if (typeof arg === 'string' && arg.startsWith(prefix)) {
      const value = arg.slice(prefix.length).trim();
      if (/^https?:\/\//i.test(value)) {
        return value.replace(/\/+$/, '');
      }
    }
  }
  return '';
}

const backendUrl = readBackendUrlArg();

contextBridge.exposeInMainWorld('printDeskElectron', {
  isElectron: true,
  platform: process.platform,
  backendUrl,
  getAppConfig: () => ipcRenderer.invoke('printdesk:get-app-config'),
  getHostname: () => ipcRenderer.invoke('printdesk:get-hostname'),
  getDeviceIdentity: () => ipcRenderer.invoke('printdesk:get-device-identity'),
  setBoundPcId: (pcId) => ipcRenderer.invoke('printdesk:set-bound-pc-id', pcId),
  getPrinters: () => ipcRenderer.invoke('printdesk:get-printers'),
  printDocument: (request) => ipcRenderer.invoke('printdesk:print-document', request),
});
