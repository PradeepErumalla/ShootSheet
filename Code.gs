var QUOTE_SHEET_NAME = "ShootSheet Quotes";
var QUOTE_HEADERS = ["Quote Number", "Client", "Shoot or Event", "Quote Date", "Updated At", "Quote Data"];

function doGet(e) {
  var callback = e && e.parameter && e.parameter.callback;
  if (!callback || !/^shootSheetJsonp[0-9]+$/.test(callback)) {
    return ContentService.createTextOutput("Invalid callback.");
  }

  try {
    var action = e.parameter.action;
    var spreadsheetId = e.parameter.spreadsheetId;
    var result;
    if (action === "list") {
      result = { quotes: listQuotes_(spreadsheetId) };
    } else if (action === "load") {
      result = { quoteData: loadQuote_(spreadsheetId, String(e.parameter.quoteNumber || "").trim()) };
    } else {
      throw new Error("Unsupported action.");
    }
    return jsonp_(callback, result);
  } catch (error) {
    return jsonp_(callback, { error: error.message || String(error) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    if (!e || !e.postData || !e.postData.contents) throw new Error("Missing quote data.");
    var quote = JSON.parse(e.postData.contents);
    var spreadsheetId = validateSpreadsheetId_(quote.spreadsheetId);
    if (!quote.quoteNumber || !quote.updatedAt || !quote.quoteData) throw new Error("Quote number or data is missing.");
    if (String(quote.quoteData).length > 45000) throw new Error("Quote data exceeds the spreadsheet cell size limit.");
    var parsed = JSON.parse(quote.quoteData);
    if (!parsed || typeof parsed !== "object" || String(parsed.no || "").trim() !== String(quote.quoteNumber).trim()) {
      throw new Error("Quote data does not match its quote number.");
    }
    if (!lock.tryLock(15000)) throw new Error("Another quote is being saved. Try again.");

    var sheet = getQuoteSheet_(spreadsheetId);
    var lastRow = sheet.getLastRow();
    var targetRow = 0;
    if (lastRow > 1) {
      var numbers = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
      for (var i = numbers.length - 1; i >= 0; i--) {
        if (String(numbers[i][0]).trim() === String(quote.quoteNumber).trim()) {
          targetRow = i + 2;
          break;
        }
      }
    }
    if (!targetRow) targetRow = lastRow + 1;
    sheet.getRange(targetRow, 1, 1, QUOTE_HEADERS.length).setValues([[
      String(quote.quoteNumber).trim(),
      String(quote.client || ""),
      String(quote.event || ""),
      String(quote.date || ""),
      String(quote.updatedAt),
      String(quote.quoteData)
    ]]);
    return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
  } catch (error) {
    return ContentService.createTextOutput(JSON.stringify({ error: error.message || String(error) }))
      .setMimeType(ContentService.MimeType.JSON);
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

function validateSpreadsheetId_(value) {
  var spreadsheetId = String(value || "").trim();
  if (!/^[A-Za-z0-9_-]{10,}$/.test(spreadsheetId)) {
    throw new Error("Paste a valid Google Sheets URL.");
  }
  return spreadsheetId;
}

function getQuoteSheet_(value) {
  var spreadsheetId = validateSpreadsheetId_(value);
  var file;
  try {
    file = DriveApp.getFileById(spreadsheetId);
  } catch (error) {
    throw new Error("Could not find that spreadsheet. Check the URL and try again.");
  }
  if (file.getMimeType() !== "application/vnd.google-apps.spreadsheet") {
    throw new Error("The link is not a Google Sheets spreadsheet.");
  }
  if (file.getSharingAccess() !== DriveApp.Access.ANYONE_WITH_LINK ||
      file.getSharingPermission() !== DriveApp.Permission.EDIT) {
    throw new Error('Share the sheet as “Anyone with the link — Editor,” then try again.');
  }
  var spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  var sheet = spreadsheet.getSheetByName(QUOTE_SHEET_NAME);
  if (!sheet) {
    var existingSheets = spreadsheet.getSheets();
    var blankSheet = existingSheets.length === 1 && existingSheets[0].getLastRow() === 0 &&
      existingSheets[0].getLastColumn() === 0 ? existingSheets[0] : null;
    if (blankSheet) {
      blankSheet.setName(QUOTE_SHEET_NAME);
      sheet = blankSheet;
    } else {
      sheet = spreadsheet.insertSheet(QUOTE_SHEET_NAME);
    }
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, QUOTE_HEADERS.length).setValues([QUOTE_HEADERS]);
  } else {
    var headers = sheet.getRange(1, 1, 1, QUOTE_HEADERS.length).getDisplayValues()[0];
    if (QUOTE_HEADERS.some(function (header, index) { return headers[index] !== header; })) {
      throw new Error('The "' + QUOTE_SHEET_NAME + '" tab has unexpected headers.');
    }
  }
  return sheet;
}

function listQuotes_(spreadsheetId) {
  var sheet = getQuoteSheet_(spreadsheetId);
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  var rows = sheet.getRange(2, 1, lastRow - 1, 5).getDisplayValues();
  var quotes = [];
  for (var i = 0; i < rows.length; i++) {
    if (!String(rows[i][0]).trim()) continue;
    quotes.push({
      quoteNumber: rows[i][0],
      client: rows[i][1],
      event: rows[i][2],
      date: rows[i][3],
      updatedAt: rows[i][4]
    });
  }
  return quotes;
}

function loadQuote_(spreadsheetId, quoteNumber) {
  if (!quoteNumber) throw new Error("Quote number is required.");
  var sheet = getQuoteSheet_(spreadsheetId);
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) throw new Error("Quote not found.");
  var rows = sheet.getRange(2, 1, lastRow - 1, QUOTE_HEADERS.length).getDisplayValues();
  for (var i = rows.length - 1; i >= 0; i--) {
    if (String(rows[i][0]).trim() === quoteNumber) return rows[i][5];
  }
  throw new Error("Quote not found.");
}

function jsonp_(callback, payload) {
  var json = JSON.stringify(payload)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  return ContentService.createTextOutput(callback + "(" + json + ");")
    .setMimeType(ContentService.MimeType.JAVASCRIPT);
}
