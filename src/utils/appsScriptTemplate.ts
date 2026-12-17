export function buildCksbDriveBridgeScript(secret: string): string {
  const safeSecret = secret.replace(/[^A-Za-z0-9_-]/g, '') || 'cksb_drive_secret_change_me';
  return `// চিরকুমার সংঘ বাংলাদেশ — Google Drive + Google Sheets Community Bridge
// আপনার প্রতিটি Google অ্যাকাউন্টের https://script.google.com এ এটি পেস্ট করে Web App হিসেবে Deploy করুন।
// Deploy settings: Execute as "Me", Who has access "Anyone".

const BRIDGE_SECRET = '${safeSecret}';
const PHOTO_FOLDER_NAME = 'CKSB_Community_Photos';
const SHEET_FILE_NAME = 'CKSB_Community_Feed';

function doGet(e) {
  return handleRequest_((e && e.parameter) || {}, false);
}

function doPost(e) {
  var payload = {};
  try {
    if (e && e.postData && e.postData.contents) {
      payload = JSON.parse(e.postData.contents);
    }
  } catch (err) {
    return jsonOut_({ ok: false, error: 'Invalid JSON payload' });
  }
  return handleRequest_(payload, true);
}

function handleRequest_(data, isPost) {
  if (!data || data.secret !== BRIDGE_SECRET) {
    return jsonOut_({ ok: false, error: 'Unauthorized bridge secret' });
  }
  var action = String(data.action || 'ping');
  if (action === 'ping') {
    return jsonOut_(getHealthStats_(Boolean(data.initSheet)));
  }
  if (action === 'getFeed') {
    return jsonOut_(getFeedData_());
  }
  if (action === 'getPhoto') {
    return jsonOut_(getPhotoData_(String(data.fileId || '')));
  }
  if (!isPost) {
    return jsonOut_({ ok: false, error: 'POST required for mutations' });
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (action === 'uploadPhoto') {
      return jsonOut_(uploadPhotoData_(data));
    }
    if (action === 'deletePhoto') {
      return jsonOut_(deletePhotoData_(String(data.fileId || '')));
    }
    if (action === 'createPost') {
      return jsonOut_(createPostRow_(data));
    }
    if (action === 'deletePost') {
      return jsonOut_(deletePostRows_(String(data.postId || '')));
    }
    if (action === 'toggleLike') {
      return jsonOut_(toggleLikeRow_(data));
    }
    if (action === 'addComment') {
      return jsonOut_(addCommentRow_(data));
    }
    if (action === 'deleteComment') {
      return jsonOut_(deleteCommentRow_(String(data.commentId || '')));
    }
    return jsonOut_({ ok: false, error: 'Unknown action: ' + action });
  } finally {
    lock.releaseLock();
  }
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function getOrCreateFolder_() {
  var props = PropertiesService.getScriptProperties();
  var folderId = props.getProperty('CKSB_FOLDER_ID');
  if (folderId) {
    try {
      var existing = DriveApp.getFolderById(folderId);
      if (existing && !existing.isTrashed()) return existing;
    } catch (e) {}
  }
  var found = DriveApp.getFoldersByName(PHOTO_FOLDER_NAME);
  var folder = found.hasNext() ? found.next() : DriveApp.createFolder(PHOTO_FOLDER_NAME);
  props.setProperty('CKSB_FOLDER_ID', folder.getId());
  return folder;
}

function getOrCreateSpreadsheet_() {
  var props = PropertiesService.getScriptProperties();
  var sheetId = props.getProperty('CKSB_SHEET_ID');
  var ss = null;
  if (sheetId) {
    try {
      ss = SpreadsheetApp.openById(sheetId);
    } catch (e) {
      ss = null;
    }
  }
  if (!ss) {
    ss = SpreadsheetApp.create(SHEET_FILE_NAME);
    props.setProperty('CKSB_SHEET_ID', ss.getId());
  }
  ensureSheetHeaders_(ss, 'Posts', ['id', 'memberId', 'memberNo', 'memberName', 'memberArea', 'memberPhoto', 'text', 'mediaJson', 'createdAt']);
  ensureSheetHeaders_(ss, 'Comments', ['id', 'postId', 'memberId', 'memberNo', 'memberName', 'memberPhoto', 'text', 'createdAt']);
  ensureSheetHeaders_(ss, 'Likes', ['id', 'postId', 'memberId', 'memberNo', 'memberName', 'createdAt']);
  return ss;
}

function ensureSheetHeaders_(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
  }
  return sheet;
}

function getHealthStats_(initSheet) {
  var folder = getOrCreateFolder_();
  var ssInfo = { sheetId: '', sheetUrl: '' };
  if (initSheet || PropertiesService.getScriptProperties().getProperty('CKSB_SHEET_ID')) {
    var ss = getOrCreateSpreadsheet_();
    ssInfo.sheetId = ss.getId();
    ssInfo.sheetUrl = ss.getUrl();
  }
  var email = '';
  try {
    email = Session.getEffectiveUser().getEmail() || '';
  } catch (e) {}
  var limitBytes = Number(DriveApp.getStorageLimit() || 0);
  var usedBytes = Number(DriveApp.getStorageUsed() || 0);
  var freeBytes = limitBytes > usedBytes ? limitBytes - usedBytes : 0;
  return {
    ok: true,
    email: email,
    folderId: folder.getId(),
    sheetId: ssInfo.sheetId,
    sheetUrl: ssInfo.sheetUrl,
    storageLimitBytes: limitBytes,
    storageUsedBytes: usedBytes,
    storageFreeBytes: freeBytes
  };
}

function uploadPhotoData_(data) {
  var folder = getOrCreateFolder_();
  var mimeType = String(data.mimeType || 'image/webp');
  var fileName = String(data.fileName || ('post_' + Date.now() + '.webp'));
  var bytes = Utilities.base64Decode(String(data.base64 || ''));
  var blob = Utilities.newBlob(bytes, mimeType, fileName);
  var file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  var limitBytes = Number(DriveApp.getStorageLimit() || 0);
  var usedBytes = Number(DriveApp.getStorageUsed() || 0);
  return {
    ok: true,
    fileId: file.getId(),
    sizeBytes: bytes.length,
    storageLimitBytes: limitBytes,
    storageUsedBytes: usedBytes,
    storageFreeBytes: limitBytes > usedBytes ? limitBytes - usedBytes : 0
  };
}

function getPhotoData_(fileId) {
  if (!fileId) return { ok: false, error: 'Missing fileId' };
  var file = DriveApp.getFileById(fileId);
  var blob = file.getBlob();
  return {
    ok: true,
    mimeType: blob.getContentType(),
    base64: Utilities.base64Encode(blob.getBytes())
  };
}

function deletePhotoData_(fileId) {
  if (!fileId) return { ok: true };
  try {
    DriveApp.getFileById(fileId).setTrashed(true);
  } catch (e) {}
  return { ok: true };
}

function getSheetObjects_(sheet, cols) {
  var values = sheet.getDataRange().getValues();
  if (!values || values.length <= 1) return [];
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    if (!row[0]) continue;
    var obj = {};
    for (var c = 0; c < cols.length; c++) {
      obj[cols[c]] = row[c] === undefined || row[c] === null ? '' : String(row[c]);
    }
    out.push(obj);
  }
  return out;
}

function getFeedData_() {
  var ss = getOrCreateSpreadsheet_();
  var posts = getSheetObjects_(ss.getSheetByName('Posts'), ['id', 'memberId', 'memberNo', 'memberName', 'memberArea', 'memberPhoto', 'text', 'mediaJson', 'createdAt']);
  var comments = getSheetObjects_(ss.getSheetByName('Comments'), ['id', 'postId', 'memberId', 'memberNo', 'memberName', 'memberPhoto', 'text', 'createdAt']);
  var likes = getSheetObjects_(ss.getSheetByName('Likes'), ['id', 'postId', 'memberId', 'memberNo', 'memberName', 'createdAt']);
  return {
    ok: true,
    sheetId: ss.getId(),
    sheetUrl: ss.getUrl(),
    posts: posts,
    comments: comments,
    likes: likes
  };
}

function createPostRow_(data) {
  var ss = getOrCreateSpreadsheet_();
  var sheet = ss.getSheetByName('Posts');
  sheet.appendRow([
    String(data.id || ''),
    String(data.memberId || ''),
    String(data.memberNo || ''),
    String(data.memberName || ''),
    String(data.memberArea || ''),
    String(data.memberPhoto || ''),
    String(data.text || ''),
    JSON.stringify(data.media || []),
    String(data.createdAt || new Date().toISOString())
  ]);
  return { ok: true, id: String(data.id || '') };
}

function deleteRowsMatchingCol_(sheet, colIdx, value) {
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (String(values[i][colIdx]) === value) {
      sheet.deleteRow(i + 1);
    }
  }
}

function deletePostRows_(postId) {
  var ss = getOrCreateSpreadsheet_();
  deleteRowsMatchingCol_(ss.getSheetByName('Posts'), 0, postId);
  deleteRowsMatchingCol_(ss.getSheetByName('Comments'), 1, postId);
  deleteRowsMatchingCol_(ss.getSheetByName('Likes'), 1, postId);
  return { ok: true };
}

function toggleLikeRow_(data) {
  var ss = getOrCreateSpreadsheet_();
  var sheet = ss.getSheetByName('Likes');
  var values = sheet.getDataRange().getValues();
  var postId = String(data.postId || '');
  var memberId = String(data.memberId || '');
  for (var i = values.length - 1; i >= 1; i--) {
    if (String(values[i][1]) === postId && String(values[i][2]) === memberId) {
      sheet.deleteRow(i + 1);
      return { ok: true, liked: false };
    }
  }
  sheet.appendRow([
    String(data.id || ('lk_' + Date.now())),
    postId,
    memberId,
    String(data.memberNo || ''),
    String(data.memberName || ''),
    String(data.createdAt || new Date().toISOString())
  ]);
  return { ok: true, liked: true };
}

function addCommentRow_(data) {
  var ss = getOrCreateSpreadsheet_();
  var sheet = ss.getSheetByName('Comments');
  sheet.appendRow([
    String(data.id || ''),
    String(data.postId || ''),
    String(data.memberId || ''),
    String(data.memberNo || ''),
    String(data.memberName || ''),
    String(data.memberPhoto || ''),
    String(data.text || ''),
    String(data.createdAt || new Date().toISOString())
  ]);
  return { ok: true, id: String(data.id || '') };
}

function deleteCommentRow_(commentId) {
  var ss = getOrCreateSpreadsheet_();
  deleteRowsMatchingCol_(ss.getSheetByName('Comments'), 0, commentId);
  return { ok: true };
}
`;
}
