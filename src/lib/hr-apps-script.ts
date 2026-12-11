/**
 * Generates a ready-to-paste Google Apps Script (`Code.gs`) for real-time
 * two-way synchronization between any company Google Sheet and FatureAqui RH.
 */
export function buildGoogleAppsScriptCode(params: {
  companyId: string;
  syncSecret: string;
  endpointUrl: string;
}): string {
  const { companyId, syncSecret, endpointUrl } = params;
  return `// ============================================================
// FatureAqui RH — Sincronização Bidirecional Automática (Google Sheets <-> FatureAqui)
// 1. Cole este código em Extensões > Apps Script no seu Google Sheets
// 2. Guarde e clique em Implementar > Nova implementação > App da Web
//    - Executar como: Eu | Quem tem acesso: Qualquer pessoa
// 3. Copie o URL da App da Web e cole no FatureAqui (RH -> Google Sheets)
// 4. Em Acionadores (Triggers), adicione um acionador "Ao editar" (On edit)
//    para a função 'onFatureAquiEdit' para sincronizar em tempo real!
// ============================================================

var FATUREAQUI_CONFIG = {
  COMPANY_ID: ${JSON.stringify(companyId)},
  SYNC_SECRET: ${JSON.stringify(syncSecret)},
  ENDPOINT_URL: ${JSON.stringify(endpointUrl)},
  MANAGED_SHEETS: ["Colaboradores", "Emergência", "Formação", "Documentos", "Pagamentos", "Dependentes", "Histórico"]
};

function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if (req.sync_secret !== FATUREAQUI_CONFIG.SYNC_SECRET) {
      return jsonResponse({ ok: false, error: "Segredo inválido" });
    }
    if (req.action === "write_snapshot") {
      writeSnapshotToSheets(req.sheets || {});
      return jsonResponse({ ok: true, mode: "write_snapshot" });
    }
    if (req.action === "read_snapshot") {
      return jsonResponse(readAllSheetsPayload());
    }
    return jsonResponse({ ok: false, error: "Ação desconhecida" });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) });
  }
}

function doGet(e) {
  var secret = e && e.parameter ? e.parameter.sync_secret : "";
  if (secret !== FATUREAQUI_CONFIG.SYNC_SECRET) {
    return jsonResponse({ ok: false, error: "Segredo inválido" });
  }
  return jsonResponse(readAllSheetsPayload());
}

/** Acionador instalável Ao Editar (On edit) */
function onFatureAquiEdit(e) {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty("FATUREAQUI_LOCK") === "1") return;
  var sheet = e && e.range ? e.range.getSheet() : null;
  if (sheet && FATUREAQUI_CONFIG.MANAGED_SHEETS.indexOf(sheet.getName()) === -1) return;
  pushSheetsToFatureAqui();
}

/** Pode também correr manualmente pelo menu do Sheets */
function pushSheetsToFatureAqui() {
  var payload = readAllSheetsPayload();
  payload.action = "ingest_from_sheets";
  payload.company_id = FATUREAQUI_CONFIG.COMPANY_ID;
  payload.sync_secret = FATUREAQUI_CONFIG.SYNC_SECRET;
  payload.replace_dependents = true;

  var res = UrlFetchApp.fetch(FATUREAQUI_CONFIG.ENDPOINT_URL, {
    method: "post",
    contentType: "application/json",
    headers: { "X-HR-Sync-Secret": FATUREAQUI_CONFIG.SYNC_SECRET },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  Logger.log("FatureAqui Sync: " + res.getResponseCode() + " " + res.getContentText());
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("FatureAqui RH")
    .addItem("Enviar agora para FatureAqui", "pushSheetsToFatureAqui")
    .addToUi();
}

function readSheetObjects(sheetName, headers) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(sheetName);
  if (!sh) return [];
  var lastRow = sh.getLastRow();
  if (lastRow < 2) return [];
  var values = sh.getRange(2, 1, lastRow - 1, headers.length).getValues();
  var out = [];
  for (var i = 0; i < values.length; i++) {
    var row = values[i];
    if (!row[0] && !row[1]) continue;
    var obj = {};
    for (var j = 0; j < headers.length; j++) {
      var v = row[j];
      obj[headers[j]] = v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), "yyyy-MM-dd") : v;
    }
    out.push(obj);
  }
  return out;
}

function readAllSheetsPayload() {
  return {
    employees: readSheetObjects("Colaboradores", [
      "employee_code","full_name","preferred_name","birth_date","_age","gender","nationality","marital_status",
      "document_number","document_expiry","nuit","inss_number","phone","whatsapp","email","province","city",
      "address","job_title","department","direct_manager","hire_date","contract_type","work_location",
      "work_schedule","status","contract_end_date","probation_end_date","termination_date","_alert","notes","_updated"
    ]),
    emergency: readSheetObjects("Emergência", ["employee_code","_name","contact_name","relationship","phone"]),
    education: readSheetObjects("Formação", ["employee_code","_name","academic_level","institution","course_area","certificates","languages","previous_experience"]),
    documents: readSheetObjects("Documentos", ["employee_code","_name","has_bi","has_nuit","has_cv","has_certificates","has_photo","has_signed_contract","has_nda","has_consent","_missing","folder_url","last_verified_at"]),
    payments: readSheetObjects("Pagamentos", ["employee_code","_name","payment_method","bank_or_operator","account_number","base_salary","allowances","_total"]),
    dependents: readSheetObjects("Dependentes", ["employee_code","_name","dependent_name","relationship","birth_date"]),
    history: readSheetObjects("Histórico", ["change_date","employee_code","_name","change_type","previous_value","new_value","recorded_by"])
  };
}

function writeSnapshotToSheets(sheets) {
  var props = PropertiesService.getScriptProperties();
  props.setProperty("FATUREAQUI_LOCK", "1");
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var defs = [
      { name: "Colaboradores", cols: 32 },
      { name: "Emergência", cols: 5 },
      { name: "Formação", cols: 8 },
      { name: "Documentos", cols: 13 },
      { name: "Pagamentos", cols: 8 },
      { name: "Dependentes", cols: 5 },
      { name: "Histórico", cols: 7 }
    ];
    for (var i = 0; i < defs.length; i++) {
      var def = defs[i];
      var rows = sheets[def.name] || [];
      var sh = ss.getSheetByName(def.name);
      if (!sh) sh = ss.insertSheet(def.name);
      var maxRows = Math.max(sh.getLastRow(), 2);
      if (maxRows > 1) {
        sh.getRange(2, 1, maxRows - 1, def.cols).clearContent();
      }
      if (rows.length > 0) {
        sh.getRange(2, 1, rows.length, def.cols).setValues(rows);
      }
    }
    SpreadsheetApp.flush();
  } finally {
    props.deleteProperty("FATUREAQUI_LOCK");
  }
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
`;
}
