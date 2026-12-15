/**
 * Generates a ready-to-paste Google Apps Script (`Code.gs`) for real-time
 * two-way synchronization between any company Google Sheet and FatureAqui RH.
 * Preserves spreadsheet formulas & automatically initializes headers on blank sheets.
 */
export function buildGoogleAppsScriptCode(params: {
  companyId: string;
  syncSecret: string;
  endpointUrl: string;
  supabaseAnonKey: string;
}): string {
  const { companyId, syncSecret, endpointUrl, supabaseAnonKey } = params;
  return `// ============================================================
// FatureAqui RH — Sincronização Bidirecional Automática (Google Sheets <-> FatureAqui)
// 1. Cole este código em Extensões > Apps Script no seu Google Sheets e GUARDE (Ctrl+S)
// 2. Clique em Implementar > Nova implementação > Tipo: App da Web
//    - Executar como: Eu | Quem tem acesso: Qualquer pessoa
// 3. Copie o URL da App da Web (terminado em /exec) e cole no FatureAqui
// 4. Volte ao Google Sheets, recarregue a página e abra o menu
//    "FatureAqui RH" > "Ativar Sincronização Automática"
// ============================================================

var FATUREAQUI_CONFIG = {
  COMPANY_ID: ${JSON.stringify(companyId)},
  SYNC_SECRET: ${JSON.stringify(syncSecret)},
  ENDPOINT_URL: ${JSON.stringify(endpointUrl)},
  SUPABASE_ANON_KEY: ${JSON.stringify(supabaseAnonKey)},
  MANAGED_SHEETS: ["Colaboradores", "Emergência", "Formação", "Documentos", "Pagamentos", "Dependentes", "Histórico"]
};

var SHEET_HEADERS = {
  "Colaboradores": [
    "N.º de colaborador", "Nome completo", "Nome preferido", "Data de nascimento", "Idade (auto)",
    "Sexo", "Nacionalidade", "Estado civil", "N.º do BI / documento", "Validade do documento",
    "NUIT", "N.º INSS", "Telefone", "WhatsApp", "E-mail", "Província", "Cidade / Distrito",
    "Bairro / Endereço", "Cargo / Função", "Departamento", "Chefia direta", "Data de admissão",
    "Tipo de contrato", "Local de trabalho", "Horário", "Estado", "Fim do contrato",
    "Fim do período experimental", "Data de saída", "Alerta (auto)", "Observações", "Última atualização"
  ],
  "Emergência": ["N.º de colaborador", "Nome do colaborador (auto)", "Contacto de emergência: nome", "Parentesco", "Telefone"],
  "Formação": ["N.º de colaborador", "Nome do colaborador (auto)", "Nível académico", "Instituição de ensino", "Curso / Área", "Outras formações e certificados", "Línguas", "Experiência anterior"],
  "Documentos": ["N.º de colaborador", "Nome do colaborador (auto)", "Cópia do BI", "Cópia do NUIT", "Currículo", "Certificados", "Fotografia tipo passe", "Contrato assinado", "Termo de confidencialidade", "Declaração de consentimento", "Em falta (auto)", "Link da pasta", "Data da última verificação"],
  "Pagamentos": ["N.º de colaborador", "Nome do colaborador (auto)", "Forma de pagamento", "Banco / Operadora", "N.º da conta / Número M-Pesa", "Salário base (MZN)", "Subsídios (MZN)", "Total mensal (MZN, auto)"],
  "Dependentes": ["N.º de colaborador", "Nome do colaborador (auto)", "Nome do dependente", "Parentesco", "Data de nascimento"],
  "Histórico": ["Data da alteração", "N.º de colaborador", "Nome do colaborador (auto)", "Tipo de alteração", "Valor anterior", "Novo valor", "Registado por"]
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

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("FatureAqui RH")
    .addItem("Enviar agora para FatureAqui", "pushSheetsToFatureAqui")
    .addItem("Ativar Sincronização Automática", "instalarAcionadorTempoReal")
    .addToUi();
}

function instalarAcionadorTempoReal() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === "onFatureAquiEdit") {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  ScriptApp.newTrigger("onFatureAquiEdit")
    .forSpreadsheet(SpreadsheetApp.getActive())
    .onEdit()
    .create();
  SpreadsheetApp.getUi().alert("Sincronização automática em tempo real ativada com sucesso!");
}

/** Acionador instalável Ao Editar (On edit) */
function onFatureAquiEdit(e) {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty("FATUREAQUI_LOCK") === "1") return;
  var sheet = e && e.range ? e.range.getSheet() : null;
  if (sheet && FATUREAQUI_CONFIG.MANAGED_SHEETS.indexOf(sheet.getName()) === -1) return;
  pushSheetsToFatureAqui();
}

function pushSheetsToFatureAqui() {
  try {
    var payload = readAllSheetsPayload();
    payload.replace_dependents = true;

    var res = UrlFetchApp.fetch(FATUREAQUI_CONFIG.ENDPOINT_URL, {
      method: "post",
      contentType: "application/json",
      headers: {
        "apikey": FATUREAQUI_CONFIG.SUPABASE_ANON_KEY,
        "Authorization": "Bearer " + FATUREAQUI_CONFIG.SUPABASE_ANON_KEY
      },
      payload: JSON.stringify({
        p_company_id: FATUREAQUI_CONFIG.COMPANY_ID,
        p_sync_secret: FATUREAQUI_CONFIG.SYNC_SECRET,
        p_payload: payload,
        p_force: true
      }),
      muteHttpExceptions: true
    });
    var code = res.getResponseCode();
    var text = res.getContentText();
    Logger.log("FatureAqui Sync: " + code + " " + text);
    try {
      var ss = SpreadsheetApp.getActiveSpreadsheet();
      if (ss && code >= 200 && code < 300) {
        var parsed = JSON.parse(text || "{}");
        ss.toast("Sincronizado com FatureAqui (" + (parsed.rowsAffected || 0) + " registo(s)).", "FatureAqui RH", 4);
      } else if (ss) {
        ss.toast("Erro ao sincronizar (" + code + "): " + text.slice(0, 140), "FatureAqui RH", 6);
      }
    } catch (_toastErr) {}
  } catch (err) {
    Logger.log("FatureAqui Sync Error: " + String(err));
  }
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

function ensureSheetWithHeaders(ss, name) {
  var sh = ss.getSheetByName(name);
  var headers = SHEET_HEADERS[name] || [];
  if (!sh) {
    sh = ss.insertSheet(name);
  }
  if (headers.length > 0) {
    var firstCell = sh.getRange(1, 1).getValue();
    if (!firstCell) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight("bold").setBackground("#ECFDF5");
      sh.setFrozenRows(1);
    }
  }
  return sh;
}

function applySheetFormulas(name, sh, count) {
  if (count <= 0) return;
  for (var idx = 0; idx < count; idx++) {
    var r = idx + 2;
    if (name === "Colaboradores") {
      sh.getRange(r, 5).setFormula('=IF(D' + r + '="","",DATEDIF(D' + r + ',TODAY(),"Y"))');
      sh.getRange(r, 30).setFormula('=IF(A' + r + '="","",IF(Z' + r + '<>"Ativo","",IF(AND(J' + r + '<>"",J' + r + '<TODAY()),"Documento expirado",IF(AND(AA' + r + '<>"",AA' + r + '<TODAY()),"Contrato terminado",IF(AND(J' + r + '<>"",J' + r + '-TODAY()<=60),"Documento expira em "&(J' + r + '-TODAY())&" dias",IF(AND(AA' + r + '<>"",AA' + r + '-TODAY()<=60),"Contrato termina em "&(AA' + r + '-TODAY())&" dias",IF(AND(AB' + r + '<>"",AB' + r + '>=TODAY(),AB' + r + '-TODAY()<=30),"Período experimental termina em "&(AB' + r + '-TODAY())&" dias","OK")))))))');
    } else if (name === "Documentos") {
      sh.getRange(r, 2).setFormula('=IF(A' + r + '="","",IFERROR(INDEX(Colaboradores!$B$2:$B$501,MATCH(A' + r + ',Colaboradores!$A$2:$A$501,0)),"N.º não encontrado"))');
      sh.getRange(r, 11).setFormula('=IF(A' + r + '="","",COUNTIF(C' + r + ':J' + r + ',"<>Sim"))');
    } else if (name === "Pagamentos") {
      sh.getRange(r, 2).setFormula('=IF(A' + r + '="","",IFERROR(INDEX(Colaboradores!$B$2:$B$501,MATCH(A' + r + ',Colaboradores!$A$2:$A$501,0)),"N.º não encontrado"))');
      sh.getRange(r, 8).setFormula('=IF(A' + r + '="","",N(F' + r + ')+N(G' + r + '))');
    } else if (name === "Emergência" || name === "Formação" || name === "Dependentes") {
      sh.getRange(r, 2).setFormula('=IF(A' + r + '="","",IFERROR(INDEX(Colaboradores!$B$2:$B$501,MATCH(A' + r + ',Colaboradores!$A$2:$A$501,0)),"N.º não encontrado"))');
    } else if (name === "Histórico") {
      sh.getRange(r, 3).setFormula('=IF(B' + r + '="","",IFERROR(INDEX(Colaboradores!$B$2:$B$501,MATCH(B' + r + ',Colaboradores!$A$2:$A$501,0)),"N.º não encontrado"))');
    }
  }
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
      if (!Object.prototype.hasOwnProperty.call(sheets, def.name)) {
        continue;
      }
      var rows = sheets[def.name] || [];
      var sh = ensureSheetWithHeaders(ss, def.name);
      var maxRows = Math.max(sh.getLastRow(), 2);
      if (maxRows > 1) {
        sh.getRange(2, 1, maxRows - 1, def.cols).clearContent();
      }
      if (rows.length > 0) {
        sh.getRange(2, 1, rows.length, def.cols).setValues(rows);
        applySheetFormulas(def.name, sh, rows.length);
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
