
// ============================================
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const fetch = require('node-fetch');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

/* ================= CONFIG ================= */
const SESSION_PATH = path.join(app.getPath('userData'), 'supabase-session.json');
const IA_ACCESS_KEY = "Bywr18Sa2jkA6XV9";
const IA_SECRET_KEY = "ppi7wJ20PP1DDSq1";
const CHUNK_SIZE = 20 * 1024 * 1024; // 20MB
const MAX_CONCURRENT = 3;
const MAX_RETRIES = 3;

let mainWindow;
let currentUser = null;
let currentSession = null;

 const supabase = createClient('https://ivbptaamwhwfyzertcyp.supabase.co','sb_publishable_9cBKOPitymt37C1oE-gvyQ_NKD2pgHO' , {
    auth: {
      persistSession: false, 
      autoRefreshToken: true
    }
  });

// Middleware - Auth state change listener
supabase.auth.onAuthStateChange((event, session) => {
  if (session) {
    currentSession = session;
    currentUser = session.user;
    saveSession(session);
  }
  if (event === 'SIGNED_OUT') {
    currentSession = null;
    currentUser = null;
    clearSession();
  }
});

// Auth helpers
function saveSession(session) {
  try {
    fs.writeFileSync(SESSION_PATH, JSON.stringify(session, null, 2));
  } catch (err) {
    console.error('Failed to save session:', err);
  }
}

function loadSession() {
  try {
    if (!fs.existsSync(SESSION_PATH)) return null;
    return JSON.parse(fs.readFileSync(SESSION_PATH, 'utf-8'));
  } catch (err) {
    console.error('Failed to load session:', err);
    return null;
  }
}

function clearSession() {
  try {
    if (fs.existsSync(SESSION_PATH)) fs.unlinkSync(SESSION_PATH);
  } catch (err) {
    console.error('Failed to clear session:', err);
  }
}

function requireAuth() {
  if (!currentUser || !currentSession) {
    throw new Error('Not authenticated');
  }
}

/* ========== WINDOW ========== */
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    autoHideMenuBar:true,
    icon:__dirname+'/assets/logo.png',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      devTools: false
    }
  });
  mainWindow.loadFile('index.html');
  mainWindow.webContents.on('console-message', (event, level, message) => {
    if (message.includes('Autofill')) {
      event.preventDefault();
    }
  });
}
app.whenReady().then(async () => {
  const savedSession = loadSession();

  if (savedSession) {
    try {
      const { data, error } = await supabase.auth.setSession(savedSession);
      if (!error && data.session) {
        currentSession = data.session;
        currentUser = data.user;
      } else {
        clearSession();
      }
    } catch (err) {
      console.error('Failed to restore session:', err);
      clearSession();
    }
  }

  createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

/* ========== AUTH HANDLERS ========== */

ipcMain.handle('auth-signup', async (event, { email, password, fullName }) => {
  try {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName }
      }
    });

    if (error) {
      return { data: null, error: { message: error.message } };
    }

    currentSession = data.session;
    currentUser = data.user;

    if (currentSession) {
      saveSession(currentSession);
    }

    return { data, error: null };
  } catch (err) {
    return { data: null, error: { message: err.message } };
  }
});

ipcMain.handle('auth-login', async (event, { email, password }) => {
  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password
    });

    if (error) {
      return { data: null, error: { message: error.message } };
    }

    currentSession = data.session;
    currentUser = data.user;

    saveSession(currentSession);

    return { data, error: null };
  } catch (err) {
    return { data: null, error: { message: err.message } };
  }
});

ipcMain.handle('auth-logout', async () => {
  try {
    await supabase.auth.signOut();
    clearSession();
    currentSession = null;
    currentUser = null;

    return { data: { success: true }, error: null };
  } catch (err) {
    return { data: null, error: { message: err.message } };
  }
});

ipcMain.handle('auth-get-user', async () => {
  return { data: currentUser, error: null };
});

ipcMain.handle('auth-update-profile', async (event, { fullName }) => {
  try {
    if (!currentSession) {
      return { data: null, error: { message: 'Not authenticated' } };
    }

    const { data, error } = await supabase.auth.updateUser({
      data: { full_name: fullName }
    });

    if (error) {
      return { data: null, error: { message: error.message } };
    }

    currentUser = data.user;
    
    // Update session with new user data
    if (currentSession) {
      currentSession.user = data.user;
      saveSession(currentSession);
    }

    return { data: data.user, error: null };
  } catch (err) {
    return { data: null, error: { message: err.message } };
  }
});

/* ========== FILE HANDLERS ========== */
ipcMain.handle('select-file', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: [
      { name: 'Media Files', extensions: ['mp4', 'avi', 'mov', 'mkv', 'mp3', 'wav', 'flac', 'm4a'] },
      { name: 'All Files', extensions: ['*'] }
    ]
  });

  if (result.canceled) return null;

  const filePath = result.filePaths[0];
  const stats = fs.statSync(filePath);

  return {
    path: filePath,
    name: path.basename(filePath),
    size: stats.size
  };
});

ipcMain.handle('start-upload', async (event, { filePath, identifier, originalName }) => {
  try {
    console.log('Starting upload:', { filePath, identifier, originalName });
    
    const stats = fs.statSync(filePath);
    const totalSize = stats.size;
    
    // Generate random unique filename
    const fileExt = path.extname(filePath).toLowerCase();
    const uniqueId = crypto.randomBytes(8).toString('hex'); // Generate 16-character random ID
    const uniqueFileName = `${uniqueId}${fileExt}`; // e.g., "a3f8c1e5b2d7f4a9.mp4"
    
    const totalParts = Math.ceil(totalSize / CHUNK_SIZE);

    console.log(`Original: ${originalName}`);
    console.log(`Unique Random Name: ${uniqueFileName}`);
    console.log(`Size: ${(totalSize / 1024 / 1024).toFixed(2)} MB, Parts: ${totalParts}`);

    const progress = {
      uploaded: 0,
      total: totalSize,
      startTime: Date.now()
    };

    const queue = [];
    for (let i = 0; i < totalParts; i++) {
      const start = i * CHUNK_SIZE;
      const end = Math.min(start + CHUNK_SIZE - 1, totalSize - 1);
      queue.push({ start, end });
    }

    const uploadChunk = async ({ start, end }) => {
      let attempt = 0;
      const chunkSize = end - start + 1;

      while (attempt < MAX_RETRIES) {
        try {
          const date = new Date().toUTCString();
          
          // Use unique random filename in signature
          const stringToSign = `PUT\n\n\n${date}\n/${identifier}/${uniqueFileName}`;
          
          console.log('String to sign:', stringToSign);
          
          const signature = crypto.createHmac("sha1", IA_SECRET_KEY)
            .update(stringToSign)
            .digest("base64");

          // Read chunk into buffer
          const buffer = Buffer.alloc(chunkSize);
          const fd = fs.openSync(filePath, 'r');
          fs.readSync(fd, buffer, 0, chunkSize, start);
          fs.closeSync(fd);

          // Update progress
          progress.uploaded += chunkSize;
          const percent = ((progress.uploaded / progress.total) * 100).toFixed(2);
          const elapsed = (Date.now() - progress.startTime) / 1000;
          const speed = elapsed > 0 ? (progress.uploaded / 1024 / 1024) / elapsed : 0;

          mainWindow.webContents.send('upload-progress', {
            uploaded: progress.uploaded,
            total: progress.total,
            percent: parseFloat(percent),
            speed: speed.toFixed(2)
          });

          // Determine content type
          const ext = path.extname(uniqueFileName).toLowerCase();
          let contentType = 'application/octet-stream';
          if (['.mp4', '.avi', '.mov', '.mkv'].includes(ext)) {
            contentType = 'video/mp4';
          } else if (['.mp3', '.wav', '.flac', '.m4a'].includes(ext)) {
            contentType = 'audio/mpeg';
          }

          // Use unique random filename in URL
          const uploadUrl = `https://s3.us.archive.org/${identifier}/${uniqueFileName}`;
          console.log('Upload URL:', uploadUrl);

          const res = await fetch(uploadUrl, {
            method: "PUT",
            headers: {
              Authorization: `LOW ${IA_ACCESS_KEY}:${signature}`,
              Date: date,
              "Content-Length": chunkSize.toString(),
              "Content-Type": contentType
            },
            body: buffer
          });

          if (!res.ok) {
            const text = await res.text();
            console.error(`Chunk upload failed: ${res.status}`, text);
            throw new Error(`HTTP ${res.status}: ${text}`);
          }

          console.log(`Uploaded chunk ${start}-${end} successfully`);
          return;

        } catch (err) {
          attempt++;
          console.error(`Chunk upload attempt ${attempt} failed:`, err.message);
          
          if (attempt >= MAX_RETRIES) {
            throw new Error(`Failed after ${MAX_RETRIES} attempts: ${err.message}`);
          }
          
          await new Promise(r => setTimeout(r, 1000 * attempt));
        }
      }
    };

    const workers = Array.from({ length: MAX_CONCURRENT }, async () => {
      while (queue.length) {
        const job = queue.shift();
        if (!job) return;
        await uploadChunk(job);
      }
    });

    await Promise.all(workers);

    console.log('Upload completed successfully');
    
    // Send upload result with unique name to frontend
    mainWindow.webContents.send('upload-complete', {
      uniqueFileName: uniqueFileName, // The random unique name
      originalFileName: originalName, // The original name for display
      url: `https://ia601704.us.archive.org/19/items/${identifier}/${uniqueFileName}`
    });

    return { success: true };

  } catch (error) {
    console.error('Upload failed:', error);
    mainWindow.webContents.send('upload-error', { message: error.message });
    return { success: false, error: error.message };
  }
});

/* ========== DATABASE IPC HANDLERS (User-specific) ========== */

ipcMain.handle('db-get-folders', async () => {
  try {
    requireAuth();

    const { data, error } = await supabase
      .from('folders')
      .select('*')
      .eq('user_id', currentUser.id)
      .order('name');

    if (error) throw error;
    return { data, error: null };

  } catch (err) {
    return { data: null, error: { message: err.message } };
  }
});

ipcMain.handle('db-create-folder', async (event, { name }) => {
  try {
    requireAuth();

    const { data, error } = await supabase
      .from('folders')
      .insert({
        name,
        file_count: 0,
        user_id: currentUser.id
      })
      .select()
      .single();

    if (error) throw error;
    return { data, error: null };

  } catch (err) {
    return { data: null, error: { message: err.message } };
  }
});

ipcMain.handle('db-delete-folder', async (event, { id }) => {
  try {
    requireAuth();

    const { error } = await supabase
      .from('folders')
      .delete()
      .eq('id', id)
      .eq('user_id', currentUser.id);

    if (error) throw error;
    return { data: { success: true }, error: null };

  } catch (err) {
    return { data: null, error: { message: err.message } };
  }
});

ipcMain.handle('db-get-files', async () => {
  try {
    requireAuth();

    const { data, error } = await supabase
      .from('files')
      .select(`
        *,
        folders (
          name
        )
      `)
      .eq('user_id', currentUser.id)
      .order('uploaded_at', { ascending: false });

    if (error) throw error;
    return { data, error: null };

  } catch (err) {
    return { data: null, error: { message: err.message } };
  }
});

ipcMain.handle('db-create-file', async (event, { fileData }) => {
  try {
    console.log('Creating file record:', fileData);
    
    // Get current user
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      throw new Error('Not authenticated');
    }
    
    // Add user_id to the file data
    const fileDataWithUser = {
      ...fileData,
      user_id: user.id,
      uploaded_at: new Date().toISOString()
    };
    
    console.log('Saving file with data:', fileDataWithUser);
    
    const { data, error } = await supabase
      .from('files')
      .insert(fileDataWithUser)
      .select()
      .single();
    
    if (error) {
      console.error('Supabase error:', error);
      throw error;
    }
    
    console.log('File saved successfully:', data);
    return { data, error: null };
    
  } catch (err) {
    console.error('Database save failed:', err);
    return { 
      data: null, 
      error: { 
        message: err.message,
        details: err.details,
        hint: err.hint
      } 
    };
  }
});

ipcMain.handle('db-delete-file', async (event, { id }) => {
  try {
    requireAuth();

    const { error } = await supabase
      .from('files')
      .delete()
      .eq('id', id)
      .eq('user_id', currentUser.id);

    if (error) throw error;
    return { data: { success: true }, error: null };

  } catch (err) {
    return { data: null, error: { message: err.message } };
  }
});
/* ========== DOWNLOAD HANDLER ========== */
ipcMain.handle('download-file', async (event, { url, originalName }) => {
  try {
    const mainWindow = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
    
    if (!mainWindow) {
      throw new Error('No window available');
    }
    
    // Show save dialog with original name
    const { filePath, canceled } = await dialog.showSaveDialog(mainWindow, {
      defaultPath: originalName,
      title: 'Save File',
      filters: [
        { name: 'All Files', extensions: ['*'] }
      ]
    });
    
    if (canceled || !filePath) {
      return { success: false, canceled: true };
    }
    
    console.log(`Downloading ${url} to ${filePath} as ${originalName}`);
    
    // Download the file with progress
    const response = await fetch(url);
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    
    const contentLength = response.headers.get('content-length');
    const totalBytes = contentLength ? parseInt(contentLength) : 0;
    
    // Get the readable stream
    const stream = response.body;
    
    // Create write stream
    const fileStream = fs.createWriteStream(filePath);
    
    // Pipe the download stream to the file
    await new Promise((resolve, reject) => {
      stream.pipe(fileStream);
      
      stream.on('error', (err) => {
        fileStream.close();
        reject(err);
      });
      
      fileStream.on('error', (err) => {
        fileStream.close();
        reject(err);
      });
      
      fileStream.on('finish', () => {
        fileStream.close();
        resolve();
      });
    });
    
    console.log(`Download completed: ${filePath}`);
    return { success: true, filePath };
    
  } catch (error) {
    console.error('Download failed:', error);
    return { success: false, error: error.message };
  }
});