import * as vscode from "vscode";
import open from "open";
import path from "path";

interface PathMapping {
  remotePrefix: string;
  networkPath: string;
  prefixToStrip?: string;
}

function isValidPath(filePath: string): boolean {
  if (!filePath || typeof filePath !== 'string') {
    return false;
  }

  const unixPathRegex = /^\/[^\0]+$/;
  const windowsPathRegex = /^([A-Za-z]:[\\/]|\\\\)[^\0]+$/;
  const relativePathRegex = /^[^\\/][^\0]*$/;

  return unixPathRegex.test(filePath) || windowsPathRegex.test(filePath) || relativePathRegex.test(filePath);
}

export function activate(context: vscode.ExtensionContext) {
  console.log('Remote-SSH reveal Explorer extension is now active!');
  console.log('Extension context:', context.extensionPath);

  let disposable = vscode.commands.registerCommand('remote-ssh-reveal-explorer.revealInExplorer', async function (arg) {
    let remotePath: string | undefined;

    if (arg instanceof vscode.Uri) {
      console.log(`Right-clicked file: ${arg.fsPath}`);
      remotePath = arg.fsPath;
    } else {
      const editor = vscode.window.activeTextEditor;
      if (editor) {
        const doc = editor.document;
        console.log(`Shortcut on active file: ${doc.uri.fsPath}`);
        remotePath = doc.uri.fsPath;
      } else {
        console.log('No editor is active');
        remotePath = undefined;
      }
    }

    if (!remotePath) {
      console.log('No remote path specified');
      vscode.window.showErrorMessage('No file or folder selected');
      return;
    }

    console.log('Reveal in Explorer command executed with path:', remotePath);
    console.log('File path:', remotePath);

    const dirPath = path.dirname(remotePath);
    console.log('Remote directory path:', dirPath);

    const localPath = networkPath(dirPath);
    console.log('Local network path:', localPath);

    try {
      await open(localPath);
      vscode.window.showInformationMessage(`Opened folder: ${localPath}`);
    } catch (error) {
      console.error('Error opening explorer:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      vscode.window.showErrorMessage(`Failed to open folder: ${localPath}. Error: ${errorMessage}`);
    }
  });

  let testDisposable = vscode.commands.registerCommand('remote-ssh-reveal-explorer.test', function () {
    console.log('Test command executed');
    vscode.window.showInformationMessage('Extension is working!');
  });

  let sftpDisposable = vscode.commands.registerCommand('remote-ssh-reveal-explorer.sftpRevealInExplorer', async function (arg) {
    let remotePath: string | undefined;

    console.log('SFTP Reveal command called with arg:', arg);
    console.log('arg type:', typeof arg);
    console.log('arg instanceof vscode.Uri:', arg instanceof vscode.Uri);
    if (arg && typeof arg === 'object') {
      console.log('arg keys:', Object.keys(arg));
      if (arg.resource) {
        console.log('arg.resource type:', typeof arg.resource);
        console.log('arg.resource keys:', Object.keys(arg.resource));
        console.log('arg.resource.fsPath:', arg.resource.fsPath);
        console.log('arg.resource.fsPath type:', typeof arg.resource.fsPath);
      }
      if (arg.resourceUri) {
        console.log('arg.resourceUri:', arg.resourceUri);
        console.log('arg.resourceUri.fsPath:', arg.resourceUri.fsPath);
      }
    }

    if (arg && arg.resource) {
      const fsPath = arg.resource.fsPath;
      if (typeof fsPath === 'string') {
        console.log('SFTP Remote Explorer path from resource.fsPath:', fsPath);

        if (!isValidPath(fsPath)) {
          vscode.window.showErrorMessage(`Invalid remote path format: ${fsPath}`);
          return;
        }
        remotePath = fsPath;
      }
    }

    if (!remotePath && arg && arg.resourceUri instanceof vscode.Uri) {
      console.log('SFTP Remote Explorer path from resourceUri.fsPath:', arg.resourceUri.fsPath);
      const fsPath = arg.resourceUri.fsPath;
      if (typeof fsPath === 'string') {
        if (!isValidPath(fsPath)) {
          vscode.window.showErrorMessage(`Invalid remote path format: ${fsPath}`);
          return;
        }
        remotePath = fsPath;
      }
    }

    if (!remotePath && arg instanceof vscode.Uri) {
      remotePath = await getRemotePathFromLocal(arg.fsPath);
      console.log('File Explorer mapped remote path:', remotePath);

      if (!remotePath || !isValidPath(remotePath)) {
        vscode.window.showErrorMessage('Failed to get valid remote path from SFTP config');
        return;
      }
    }

    if (!remotePath) {
      vscode.window.showErrorMessage('No valid path provided for SFTP reveal');
      console.error('Failed to extract remote path from arg:', arg);
      return;
    }

    const dirPath = path.dirname(remotePath);
    console.log('Remote directory path:', dirPath);

    const localNetworkPath = networkPath(dirPath);
    console.log('Mapped local network path:', localNetworkPath);

    try {
      await open(localNetworkPath);
      vscode.window.showInformationMessage(`Opened folder: ${localNetworkPath}`);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      vscode.window.showErrorMessage(`Failed to open folder: ${localNetworkPath}. Error: ${errorMessage}`);
    }
  });

  context.subscriptions.push(disposable);
  context.subscriptions.push(testDisposable);
  context.subscriptions.push(sftpDisposable);
  console.log('Commands registered successfully');
}

async function getRemotePathFromLocal(localPath: string): Promise<string | undefined> {
  const workspaceFolder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(localPath));
  if (!workspaceFolder) {
    return undefined;
  }

  const configPath = path.join(workspaceFolder.uri.fsPath, '.vscode', 'sftp.json');

  try {
    const fs = await import('fs');
    const configContent = await fs.promises.readFile(configPath, 'utf-8');
    const configs = JSON.parse(configContent);
    const configArray = Array.isArray(configs) ? configs : [configs];

    const config = configArray[0];
    if (!config || !config.remotePath) {
      vscode.window.showErrorMessage('SFTP config does not contain remotePath');
      return undefined;
    }

    if (!isValidPath(config.remotePath)) {
      vscode.window.showErrorMessage(`Invalid remotePath format in SFTP config: ${config.remotePath}`);
      return undefined;
    }

    const localContext = config.context
      ? path.resolve(workspaceFolder.uri.fsPath, config.context)
      : workspaceFolder.uri.fsPath;

    const relativePath = path.relative(localContext, localPath);
    const remotePath = path.posix.join(config.remotePath, relativePath);

    return remotePath;
  } catch (error) {
    console.error('Failed to read SFTP config:', error);
    vscode.window.showErrorMessage('Failed to read SFTP config file');
    return undefined;
  }
}

function networkPath(remotePath: string): string {
  const config = vscode.workspace.getConfiguration("remote-ssh-reveal-explorer");
  const pathMappings = config.get<PathMapping[]>("pathMappings", []);

  console.log('Path mappings:', JSON.stringify(pathMappings));
  console.log('Remote path:', remotePath);

  const isWindowsRemote = isWindowsPath(remotePath);
  console.log('Is Windows remote:', isWindowsRemote);

  let normalizedRemotePath = remotePath;
  if (isWindowsRemote) {
    normalizedRemotePath = normalizeWindowsPath(remotePath);
    console.log('Normalized remote path:', normalizedRemotePath);
  }

  for (const mapping of pathMappings) {
    console.log('Checking mapping:', mapping.remotePrefix, '->', mapping.networkPath);
    
    let normalizedRemotePrefix = mapping.remotePrefix;
    let normalizedPrefixToStrip = mapping.prefixToStrip;
    
    if (isWindowsRemote) {
      normalizedRemotePrefix = normalizeWindowsPath(mapping.remotePrefix);
      if (mapping.prefixToStrip) {
        normalizedPrefixToStrip = normalizeWindowsPath(mapping.prefixToStrip);
      }
      console.log('Normalized remotePrefix:', normalizedRemotePrefix);
    }
    
    const matches = isWindowsRemote 
      ? normalizedRemotePath.toLowerCase().startsWith(normalizedRemotePrefix.toLowerCase())
      : normalizedRemotePath.startsWith(normalizedRemotePrefix);
    
    if (matches) {
      let strippedPath = normalizedRemotePath.slice(normalizedRemotePrefix.length);
      console.log('Stripped path after remotePrefix:', strippedPath);

      if (normalizedPrefixToStrip) {
        const prefixMatches = isWindowsRemote
          ? strippedPath.toLowerCase().startsWith(normalizedPrefixToStrip.toLowerCase())
          : strippedPath.startsWith(normalizedPrefixToStrip);
        
        if (prefixMatches) {
          strippedPath = strippedPath.slice(normalizedPrefixToStrip.length);
          console.log('Stripped path after prefixToStrip:', strippedPath);
        }
      }

      const result = `${mapping.networkPath}${strippedPath}`;
      console.log('Mapped result:', result);
      return result;
    }
  }

  console.log('No mapping matched, using fallback configuration');
  const prefixToStrip = config.get<string>("pathPrefixToStrip", "");
  
  let remotepathWithoutPrefix = normalizedRemotePath;
  if (prefixToStrip) {
    let normalizedPrefixToStrip = prefixToStrip;
    if (isWindowsRemote) {
      normalizedPrefixToStrip = normalizeWindowsPath(prefixToStrip);
    }
    
    const matches = isWindowsRemote
      ? normalizedRemotePath.toLowerCase().startsWith(normalizedPrefixToStrip.toLowerCase())
      : normalizedRemotePath.startsWith(normalizedPrefixToStrip);
    
    if (matches) {
      remotepathWithoutPrefix = normalizedRemotePath.slice(normalizedPrefixToStrip.length);
    }
  }

  const networkPathConfig = config.get<string>("networkPath", "");
  const result = `${networkPathConfig}${remotepathWithoutPrefix}`;
  console.log('Fallback result:', result);
  return result;
}

function isWindowsPath(filePath: string): boolean {
  const windowsPathRegex = /^[A-Za-z]:[\\/]/;
  const uncPathRegex = /^\\\\/;
  return windowsPathRegex.test(filePath) || uncPathRegex.test(filePath);
}

function normalizeWindowsPath(filePath: string): string {
  return filePath.replace(/\//g, '\\');
}

export function deactivate() { }