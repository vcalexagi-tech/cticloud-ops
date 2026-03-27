import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const CONFIG_PATH =
  process.env.CTICLOUD_CONFIG_PATH ||
  path.join(os.homedir(), ".openclaw", "cticloud.json");

const SIGN_STRATEGIES = {
  manual: "manual",
  md5SortedQuerySuffixSecret: "md5_sorted_query_suffix_secret",
  md5EnterpriseTimestampToken: "md5_enterprise_timestamp_token",
};
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const TASK_FILE_PARSER_PATH = path.join(SCRIPT_DIR, "parse_cticloud_task_file.py");

function readConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    throw new Error(
      `CTICloud config not found at ${CONFIG_PATH}. Create the file before using this tool.`,
    );
  }

  const config = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
  if (!config.baseUrl) {
    throw new Error(`Missing "baseUrl" in ${CONFIG_PATH}`);
  }
  if (!config.enterpriseId) {
    throw new Error(`Missing "enterpriseId" in ${CONFIG_PATH}`);
  }

  return config;
}

function nowTimestamp() {
  return Math.floor(Date.now() / 1000).toString();
}

function encodeQuery(params) {
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") {
      continue;
    }
    searchParams.set(key, String(value));
  }
  return searchParams.toString();
}

function md5(input) {
  return crypto.createHash("md5").update(input).digest("hex");
}

function buildSign({ query, providedSign, config }) {
  if (providedSign) {
    return String(providedSign);
  }

  const signConfig = config.sign || {};
  const strategy = signConfig.strategy || SIGN_STRATEGIES.manual;
  if (strategy === SIGN_STRATEGIES.manual) {
    throw new Error(
      "Missing sign. Current CTICloud config uses manual signing, so pass sign/createSign/importSign when calling the tool.",
    );
  }

  if (strategy === SIGN_STRATEGIES.md5SortedQuerySuffixSecret) {
    if (!signConfig.secret) {
      throw new Error(
        `sign.strategy is "${SIGN_STRATEGIES.md5SortedQuerySuffixSecret}" but sign.secret is missing in ${CONFIG_PATH}`,
      );
    }
    const base = Object.entries(query)
      .filter(([, value]) => value !== undefined && value !== null && value !== "")
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, value]) => `${key}=${String(value)}`)
      .join("&");
    return md5(`${base}${signConfig.secret}`);
  }

  if (strategy === SIGN_STRATEGIES.md5EnterpriseTimestampToken) {
    const token = signConfig.token;
    const enterpriseId = String(query.enterpriseId ?? config.enterpriseId ?? "");
    const timestamp = String(query.timestamp ?? "");
    if (!token) {
      throw new Error(
        `sign.strategy is "${SIGN_STRATEGIES.md5EnterpriseTimestampToken}" but sign.token is missing in ${CONFIG_PATH}`,
      );
    }
    if (!enterpriseId || !timestamp) {
      throw new Error(
        `Automatic signing requires enterpriseId and timestamp. Received enterpriseId="${enterpriseId}" timestamp="${timestamp}"`,
      );
    }
    return md5(`${enterpriseId}${timestamp}${token}`);
  }

  throw new Error(`Unsupported sign strategy: ${strategy}`);
}

function buildHeaders(config, extraHeaders = {}) {
  const headers = {
    ...(config.headers || {}),
    ...extraHeaders,
  };

  if (config.cookie) {
    headers.Cookie = config.cookie;
  }

  return headers;
}

function buildRequestPreview({ method, url, headers, body }) {
  return {
    method,
    url,
    headers,
    body: body ?? null,
  };
}

function parseTaskTelListFromFile(args) {
  if (!args.filePath) {
    return null;
  }

  if (!fs.existsSync(TASK_FILE_PARSER_PATH)) {
    throw new Error(`Spreadsheet parser not found at ${TASK_FILE_PARSER_PATH}`);
  }

  const parserArgs = [
    TASK_FILE_PARSER_PATH,
    "--file",
    String(args.filePath),
  ];

  if (args.sheetName) {
    parserArgs.push("--sheet-name", String(args.sheetName));
  }
  if (args.sheetIndex !== undefined && args.sheetIndex !== null) {
    parserArgs.push("--sheet-index", String(args.sheetIndex));
  }
  if (args.headerRow !== undefined && args.headerRow !== null) {
    parserArgs.push("--header-row", String(args.headerRow));
  }
  if (args.telColumn) {
    parserArgs.push("--tel-column", String(args.telColumn));
  }
  if (args.priorityColumn) {
    parserArgs.push("--priority-column", String(args.priorityColumn));
  }
  if (args.clidColumn) {
    parserArgs.push("--clid-column", String(args.clidColumn));
  }
  if (args.backupTelsColumn) {
    parserArgs.push("--backup-tels-column", String(args.backupTelsColumn));
  }
  if (Array.isArray(args.propertyColumns) && args.propertyColumns.length > 0) {
    parserArgs.push("--property-columns", args.propertyColumns.map(String).join(","));
  }

  const result = spawnSync("python3", parserArgs, {
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });

  if (result.error) {
    throw new Error(`Failed to parse spreadsheet: ${result.error.message}`);
  }

  const stdout = result.stdout?.trim();
  let parsed = null;
  if (stdout) {
    try {
      parsed = JSON.parse(stdout);
    } catch {
      parsed = null;
    }
  }

  if (result.status !== 0) {
    const parserError =
      parsed?.error ||
      result.stderr?.trim() ||
      stdout ||
      `Spreadsheet parser exited with code ${result.status}`;
    throw new Error(`Failed to parse spreadsheet: ${parserError}`);
  }

  if (!parsed?.ok || !Array.isArray(parsed.taskTelList)) {
    throw new Error(`Spreadsheet parser returned invalid data: ${stdout || result.stderr || "<empty>"}`);
  }

  return parsed.taskTelList;
}

async function sendJsonRequest({ method, url, headers, body }) {
  const response = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const rawText = await response.text();
  let parsed;
  try {
    parsed = rawText ? JSON.parse(rawText) : null;
  } catch {
    parsed = rawText;
  }

  if (!response.ok) {
    throw new Error(
      `CTICloud request failed with HTTP ${response.status}: ${typeof parsed === "string" ? parsed : JSON.stringify(parsed)}`,
    );
  }

  return {
    status: response.status,
    headers: Object.fromEntries(response.headers.entries()),
    data: parsed,
  };
}

function makeTextResult(payload) {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

function findTaskId(value) {
  if (!value || typeof value !== "object") {
    return null;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findTaskId(item);
      if (found) {
        return found;
      }
    }
    return null;
  }

  const directKeys = ["taskId", "taskID", "id"];
  for (const key of directKeys) {
    if (value[key] !== undefined && value[key] !== null && value[key] !== "") {
      return String(value[key]);
    }
  }

  for (const nested of Object.values(value)) {
    const found = findTaskId(nested);
    if (found) {
      return found;
    }
  }

  return null;
}

function buildCreateTaskRequest(args, config) {
  const timestamp = String(args.timestamp || nowTimestamp());
  const queryWithoutSign = {
    enterpriseId: String(config.enterpriseId),
    validateType: String(args.validateType ?? config.validateType ?? 2),
    timestamp,
    name: args.name,
    type: String(args.type ?? config.defaults?.taskType ?? 2),
    description: args.description ?? config.defaults?.description ?? "",
    ivrId: String(args.ivrId ?? config.defaults?.ivrId ?? ""),
  };

  const sign = buildSign({
    query: queryWithoutSign,
    providedSign: args.sign,
    config,
  });

  const query = {
    ...queryWithoutSign,
    sign,
  };

  const url = `${config.baseUrl.replace(/\/$/, "")}${config.endpoints?.createTask ?? "/interface/v10/task/create"}?${encodeQuery(query)}`;
  return {
    method: (config.endpoints?.createTaskMethod || "GET").toUpperCase(),
    url,
    headers: buildHeaders(config),
    body: null,
    query,
  };
}

function buildImportTaskRequest(args, config) {
  const timestamp = String(args.timestamp || nowTimestamp());
  const queryWithoutSign = {
    validateType: String(args.validateType ?? config.validateType ?? 2),
    enterpriseId: String(config.enterpriseId),
    timestamp,
  };

  const sign = buildSign({
    query: queryWithoutSign,
    providedSign: args.sign,
    config,
  });

  const query = {
    ...queryWithoutSign,
    sign,
  };

  const taskTelList = normalizeTaskTelList(args);

  const body = pruneUndefinedFields({
    isRepeat: Number(args.isRepeat ?? config.defaults?.isRepeat ?? 1),
    name: args.name ?? config.defaults?.importName ?? "外呼任务",
    taskId: String(args.taskId),
    fileId:
      args.fileId === undefined || args.fileId === null || args.fileId === ""
        ? undefined
        : Number(args.fileId),
    priority:
      args.priority === undefined || args.priority === null || args.priority === ""
        ? undefined
        : Number(args.priority),
    bridgeVoicePath:
      args.bridgeVoicePath === undefined ||
      args.bridgeVoicePath === null ||
      args.bridgeVoicePath === ""
        ? undefined
        : String(args.bridgeVoicePath),
    bridgeVoiceType:
      args.bridgeVoiceType === undefined ||
      args.bridgeVoiceType === null ||
      args.bridgeVoiceType === ""
        ? undefined
        : Number(args.bridgeVoiceType),
    importTelAutoStart: Number(
      args.importTelAutoStart ?? config.defaults?.importTelAutoStart ?? 1,
    ),
    taskTelList,
  });

  const url = `${config.baseUrl.replace(/\/$/, "")}${config.endpoints?.importTaskTel ?? "/interface/v10/task/importTaskTel"}?${encodeQuery(query)}`;
  return {
    method: "POST",
    url,
    headers: buildHeaders(config, {
      "Content-Type": "application/json",
    }),
    body,
    query,
  };
}

function pruneUndefinedFields(value) {
  return Object.fromEntries(
    Object.entries(value).filter(([, fieldValue]) => fieldValue !== undefined && fieldValue !== null && fieldValue !== ""),
  );
}

function pruneNestedEmptyFields(value) {
  if (Array.isArray(value)) {
    const normalized = value
      .map((item) => pruneNestedEmptyFields(item))
      .filter((item) => item !== undefined);
    return normalized.length > 0 ? normalized : undefined;
  }

  if (value && typeof value === "object") {
    const normalized = Object.fromEntries(
      Object.entries(value)
        .map(([key, item]) => [key, pruneNestedEmptyFields(item)])
        .filter(([, item]) => item !== undefined),
    );
    return Object.keys(normalized).length > 0 ? normalized : undefined;
  }

  if (value === undefined || value === null || value === "") {
    return undefined;
  }

  return value;
}

function normalizeTaskTelEntry(entry) {
  if (typeof entry === "string" || typeof entry === "number") {
    return { tel: String(entry) };
  }
  if (!entry || typeof entry !== "object") {
    throw new Error(`Invalid taskTelList entry: ${JSON.stringify(entry)}`);
  }

  const propertyObject =
    entry.property && typeof entry.property === "object"
      ? pruneNestedEmptyFields(entry.property)
      : undefined;
  const propertyValue = propertyObject ? JSON.stringify(propertyObject) : entry.property;

  if (entry.tel === undefined || entry.tel === null || entry.tel === "") {
    throw new Error(`Each taskTelList entry requires tel: ${JSON.stringify(entry)}`);
  }

  return pruneUndefinedFields({
    tel: String(entry.tel),
    backupTels:
      entry.backupTels === undefined || entry.backupTels === null || entry.backupTels === ""
        ? undefined
        : String(entry.backupTels),
    property:
      propertyValue === undefined || propertyValue === null || propertyValue === ""
        ? undefined
        : String(propertyValue),
    priority:
      entry.priority === undefined || entry.priority === null || entry.priority === ""
        ? undefined
        : Number(entry.priority),
    clid:
      entry.clid === undefined || entry.clid === null || entry.clid === ""
        ? undefined
        : String(entry.clid),
    clidGroup:
      entry.clidGroup === undefined || entry.clidGroup === null || entry.clidGroup === ""
        ? undefined
        : String(entry.clidGroup),
  });
}

function normalizeTaskTelList(args) {
  const source = args.taskTelList ?? args.phones ?? parseTaskTelListFromFile(args);
  if (!Array.isArray(source) || source.length === 0) {
    throw new Error("At least one phone/taskTelList entry or spreadsheet file is required.");
  }
  return source.map(normalizeTaskTelEntry);
}

function buildPreviewOutcallRequest(args, config) {
  const timestamp = String(args.timestamp || nowTimestamp());
  const queryWithoutSign = {
    validateType: String(args.validateType ?? config.validateType ?? 2),
    enterpriseId: String(config.enterpriseId),
    timestamp,
    cno: String(args.cno ?? config.defaults?.previewCno ?? ""),
    tel: String(args.tel),
    departmentId: args.departmentId ?? config.defaults?.departmentId ?? "",
  };

  const sign = buildSign({
    query: queryWithoutSign,
    providedSign: args.sign,
    config,
  });

  const query = {
    ...queryWithoutSign,
    sign,
  };

  const url = `${config.baseUrl.replace(/\/$/, "")}${config.endpoints?.previewOutcall ?? "/interface/v10/previewOutcall"}?${encodeQuery(query)}`;
  return {
    method: "GET",
    url,
    headers: buildHeaders(config),
    body: null,
    query,
  };
}

function buildSeatActionRequest(args, config, { endpoint, fields, method = "GET" }) {
  const timestamp = String(args.timestamp || nowTimestamp());
  const queryWithoutSign = {
    validateType: String(args.validateType ?? config.validateType ?? 2),
    enterpriseId: String(config.enterpriseId),
    timestamp,
    departmentId: args.departmentId ?? config.defaults?.departmentId ?? "",
  };

  for (const [key, value] of Object.entries(fields)) {
    queryWithoutSign[key] = value;
  }

  const sign = buildSign({
    query: queryWithoutSign,
    providedSign: args.sign,
    config,
  });

  const query = {
    ...queryWithoutSign,
    sign,
  };

  const url = `${config.baseUrl.replace(/\/$/, "")}${endpoint}?${encodeQuery(query)}`;
  return {
    method,
    url,
    headers: buildHeaders(config),
    body: null,
    query,
  };
}

function normalizeTransferVariables(value) {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }
  if (typeof value === "string") {
    return value;
  }
  return JSON.stringify(value);
}

function buildAgentLoginRequest(args, config) {
  const bindTel = String(args.bindTel ?? config.defaults?.bindTel ?? "");
  const bindType = args.bindType ?? config.defaults?.bindType;
  if (!bindTel) {
    throw new Error("agent login requires bindTel, either via args.bindTel or config.defaults.bindTel");
  }
  if (bindType === undefined || bindType === null || bindType === "") {
    throw new Error("agent login requires bindType, either via args.bindType or config.defaults.bindType");
  }

  return buildSeatActionRequest(args, config, {
    endpoint: config.endpoints?.agentLogin ?? "/interface/v10/agent/login",
    fields: {
      cno: String(args.cno),
      bindTel,
      bindType: Number(bindType),
      loginStatus: args.loginStatus ?? config.defaults?.loginStatus,
      pauseDescription: args.pauseDescription ?? config.defaults?.pauseDescription ?? "",
    },
  });
}

function buildAgentLogoutRequest(args, config) {
  return buildSeatActionRequest(args, config, {
    endpoint: config.endpoints?.agentLogout ?? "/interface/v10/agent/logout",
    fields: {
      cno: String(args.cno),
      removeBinding: args.removeBinding ?? config.defaults?.removeBinding,
      isKickout: args.isKickout ?? config.defaults?.isKickout,
      ignoreOffline: args.ignoreOffline ?? config.defaults?.ignoreOffline,
    },
  });
}

function buildAgentPauseRequest(args, config) {
  return buildSeatActionRequest(args, config, {
    endpoint: config.endpoints?.agentPause ?? "/interface/v10/agent/pause",
    fields: {
      cno: String(args.cno),
      type: Number(args.type ?? config.defaults?.pauseType ?? 1),
      description: String(args.description ?? config.defaults?.pauseDescription ?? ""),
    },
  });
}

function buildAgentUnpauseRequest(args, config) {
  return buildSeatActionRequest(args, config, {
    endpoint: config.endpoints?.agentUnpause ?? "/interface/v10/agent/unpause",
    fields: {
      cno: String(args.cno),
    },
  });
}

function buildAgentTransferRequest(args, config) {
  if (!args.cno && !args.uniqueId && !args.requestUniqueId) {
    throw new Error("agent transfer requires one of cno, uniqueId, or requestUniqueId");
  }

  return buildSeatActionRequest(args, config, {
    endpoint: config.endpoints?.agentTransfer ?? "/interface/v10/agent/transfer",
    fields: {
      cno: args.cno ? String(args.cno) : undefined,
      uniqueId: args.uniqueId ? String(args.uniqueId) : undefined,
      requestUniqueId: args.requestUniqueId ? String(args.requestUniqueId) : undefined,
      objectType: Number(args.objectType),
      transferObject: String(args.transferObject),
      transferVariables: normalizeTransferVariables(args.transferVariables),
      transferDialSayAgent: args.transferDialSayAgent,
      transferDialAgentHold: args.transferDialAgentHold,
      isInvestigation: args.isInvestigation,
    },
  });
}

function getLocalDateString(date = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Shanghai",
  }).format(date);
}

function getDateRangeForLocalDay(dateText) {
  const [year, month, day] = String(dateText).split("-").map(Number);
  const start = new Date(Date.UTC(year, month - 1, day, 0, 0, 0));
  const end = new Date(Date.UTC(year, month - 1, day, 23, 59, 59));
  const offsetMs = 8 * 60 * 60 * 1000;
  return {
    startTime: Math.floor((start.getTime() - offsetMs) / 1000),
    endTime: Math.floor((end.getTime() - offsetMs) / 1000),
  };
}

function buildPredictiveCallQueryRequest(args, config) {
  const timestamp = String(args.timestamp || nowTimestamp());
  const queryWithoutSign = {
    validateType: String(args.validateType ?? config.validateType ?? 2),
    enterpriseId: String(config.enterpriseId),
    timestamp,
    taskId: args.taskId,
    taskFileId: args.taskFileId,
    uniqueId: args.uniqueId,
    requestUniqueId: args.requestUniqueId,
    customerNumber: args.phone ?? args.customerNumber,
    cno: args.cno,
    gno: args.gno,
    calleeNumber: args.calleeNumber,
    clid: args.clid,
    displayNumber: args.displayNumber,
    downGrade: args.downGrade,
    status: args.status,
    province: args.province,
    city: args.city,
    agentName: args.agentName,
    timeRangeType: args.timeRangeType,
    startTime: args.startTime,
    endTime: args.endTime,
    start: args.start ?? 0,
    limit: args.limit ?? 10,
    userFieldkey: args.userFieldkey,
    userFieldValue: args.userFieldValue,
    isRealAnswer: args.isRealAnswer,
  };

  const sign = buildSign({
    query: queryWithoutSign,
    providedSign: args.sign,
    config,
  });

  const query = {
    ...queryWithoutSign,
    sign,
  };

  const url = `${config.baseUrl.replace(/\/$/, "")}/interface/v10/cdr/predictiveCall/query?${encodeQuery(query)}`;
  return {
    method: "GET",
    url,
    headers: buildHeaders(config),
    body: null,
    query,
  };
}

function buildRecordUrlRequest(args, config) {
  const timestamp = String(args.timestamp || nowTimestamp());
  const queryWithoutSign = {
    validateType: String(args.validateType ?? config.validateType ?? 2),
    enterpriseId: String(config.enterpriseId),
    timestamp,
    recordType: args.recordType,
    recordFile: String(args.recordFile),
    recordFormat: args.recordFormat ?? 0,
    callType: args.callType,
    recordSide: args.recordSide,
    download: args.download,
  };

  const sign = buildSign({
    query: queryWithoutSign,
    providedSign: args.sign,
    config,
  });

  const query = {
    ...queryWithoutSign,
    sign,
  };

  const url = `${config.baseUrl.replace(/\/$/, "")}/interface/v10/record/getUrl?${encodeQuery(query)}`;
  return {
    method: "GET",
    url,
    headers: buildHeaders(config),
    body: null,
    query,
  };
}

function buildRasrQueryRequest(args, config) {
  const timestamp = String(args.timestamp || nowTimestamp());
  const queryWithoutSign = {
    validateType: String(args.validateType ?? config.validateType ?? 2),
    enterpriseId: String(config.enterpriseId),
    timestamp,
    uniqueId: String(args.uniqueId),
  };

  const sign = buildSign({
    query: queryWithoutSign,
    providedSign: args.sign,
    config,
  });

  const query = {
    ...queryWithoutSign,
    sign,
  };

  const url = `${config.baseUrl.replace(/\/$/, "")}/interface/v10/rasrEvent/query?${encodeQuery(query)}`;
  return {
    method: "GET",
    url,
    headers: buildHeaders(config),
    body: null,
    query,
  };
}

function buildPredictiveDailyReportRequest(args, config) {
  const timestamp = String(args.timestamp || nowTimestamp());
  const date = String(args.date || getLocalDateString());
  const queryWithoutSign = {
    validateType: String(args.validateType ?? config.validateType ?? 2),
    enterpriseId: String(config.enterpriseId),
    timestamp,
    timeRangeType: String(args.timeRangeType ?? 1),
    startTime: String(args.startDate ?? args.startTime ?? date),
    endTime: String(args.endDate ?? args.endTime ?? date),
    taskIds: Array.isArray(args.taskIds) ? args.taskIds.join(",") : args.taskIds,
    start: args.start ?? 0,
    limit: args.limit ?? 100,
  };

  const sign = buildSign({
    query: queryWithoutSign,
    providedSign: args.sign,
    config,
  });

  const query = {
    ...queryWithoutSign,
    sign,
  };

  const url = `${config.baseUrl.replace(/\/$/, "")}/interface/v10/outboundReport/predictiveDailyObReport?${encodeQuery(query)}`;
  return {
    method: "GET",
    url,
    headers: buildHeaders(config),
    body: null,
    query,
  };
}

function buildTaskQueryRequest(args, config) {
  const timestamp = String(args.timestamp || nowTimestamp());
  const queryWithoutSign = {
    validateType: String(args.validateType ?? config.validateType ?? 2),
    enterpriseId: String(config.enterpriseId),
    timestamp,
    type: String(args.type ?? config.defaults?.taskType ?? 2),
    name: args.name,
    status: args.status,
    autoStart: args.autoStart,
    autoStop: args.autoStop,
    timeType: args.timeType,
    startTime: args.startTime,
    endTime: args.endTime,
    start: args.start ?? 0,
    limit: args.limit ?? 20,
  };

  const sign = buildSign({
    query: queryWithoutSign,
    providedSign: args.sign,
    config,
  });

  const query = {
    ...queryWithoutSign,
    sign,
  };

  const url = `${config.baseUrl.replace(/\/$/, "")}/interface/v10/task/query?${encodeQuery(query)}`;
  return {
    method: "GET",
    url,
    headers: buildHeaders(config),
    body: null,
    query,
  };
}

function buildTaskGetRequest(args, config) {
  const timestamp = String(args.timestamp || nowTimestamp());
  const queryWithoutSign = {
    validateType: String(args.validateType ?? config.validateType ?? 2),
    enterpriseId: String(config.enterpriseId),
    timestamp,
    taskId: String(args.taskId),
  };

  const sign = buildSign({
    query: queryWithoutSign,
    providedSign: args.sign,
    config,
  });

  const query = {
    ...queryWithoutSign,
    sign,
  };

  const url = `${config.baseUrl.replace(/\/$/, "")}/interface/v10/task/get?${encodeQuery(query)}`;
  return {
    method: "GET",
    url,
    headers: buildHeaders(config),
    body: null,
    query,
  };
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function safeJsonParse(value, fallback) {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }
  if (typeof value !== "string") {
    return value;
  }
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function normalizeSegmentList(value, speaker) {
  const parsed = safeJsonParse(value, []);
  return asArray(parsed)
    .map((item, index) => {
      const text = String(item?.text ?? "").trim();
      if (!text) {
        return null;
      }
      const extra = safeJsonParse(item?.extra, item?.extra ?? null);
      const beginTime = Number(item?.beginTime ?? 0);
      const endTime = Number(item?.endTime ?? beginTime);
      return {
        id: `${speaker}-${index}`,
        speaker,
        text,
        beginTime: Number.isFinite(beginTime) ? beginTime : 0,
        endTime: Number.isFinite(endTime) ? endTime : beginTime,
        extra,
      };
    })
    .filter(Boolean);
}

function buildConversation(rasrEntry) {
  const customerSegments = normalizeSegmentList(rasrEntry?.text, "customer");
  const botSegments = normalizeSegmentList(rasrEntry?.botText, "bot");
  const transcript = [...customerSegments, ...botSegments].sort((left, right) => {
    if (left.beginTime !== right.beginTime) {
      return left.beginTime - right.beginTime;
    }
    if (left.endTime !== right.endTime) {
      return left.endTime - right.endTime;
    }
    return left.speaker.localeCompare(right.speaker);
  });

  return {
    transcript,
    customerSegments,
    botSegments,
  };
}

function summarizeSegments(segments, limit = 2) {
  const seen = new Set();
  const items = [];
  for (const segment of segments) {
    const extra = segment.extra && typeof segment.extra === "object" ? segment.extra : {};
    if (extra?.ignore === "1" || extra?.ignore === 1) {
      continue;
    }
    const normalized = segment.text.replace(/\s+/g, " ").trim();
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    items.push(normalized);
    if (items.length >= limit) {
      break;
    }
  }
  return items;
}

function formatDurationSeconds(value) {
  const seconds = Number(value ?? 0);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return "0秒";
  }
  if (seconds < 60) {
    return `${seconds}秒`;
  }
  const minutes = Math.floor(seconds / 60);
  const remain = seconds % 60;
  return remain ? `${minutes}分${remain}秒` : `${minutes}分`;
}

function toInt(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function getTaskStatusLabel(status) {
  const map = {
    "0": "初始",
    "1": "运行中",
    "2": "暂停",
    "3": "结束",
  };
  return map[String(status)] || String(status ?? "");
}

function normalizeTaskProperty(task) {
  if (!task || typeof task !== "object") {
    return null;
  }
  return {
    taskId: String(task.id ?? ""),
    name: task.name ?? "",
    description: task.description ?? "",
    status: String(task.status ?? ""),
    statusLabel: getTaskStatusLabel(task.status),
    statusDescription: task.statusDescription ?? "",
    type: String(task.type ?? ""),
    createTime: task.createTime ?? null,
    startTime: task.startTime ?? null,
    overTime: task.overTime ?? null,
    autoStart: String(task.autoStart ?? ""),
    autoStop: String(task.autoStop ?? ""),
    ivrId: task.ivrId ?? null,
    cnos: task.cnos ?? "",
    concurrency: task.concurrency ?? null,
    quotiety: task.quotiety ?? null,
    wrapup: task.wrapup ?? null,
    answerRate: task.answerRate ?? null,
    predictAdjust: task.predictAdjust ?? null,
    maxWaitTime: task.maxWaitTime ?? null,
    callbackUrl: task.callbackUrl ?? null,
    raw: task,
  };
}

function buildDailyReportSummary({ reportDate, reportData, rawCdrRows = [] }) {
  const officialTotal = reportData?.totalStatistic || {};
  const taskRows = asArray(reportData?.list);
  const calledCount = toInt(officialTotal.calledCount);
  const answerCount = toInt(officialTotal.answerCount);
  const bridgeCount = toInt(officialTotal.bridgeCount);
  const useRawCdrFallback = calledCount === 0 && rawCdrRows.length > 0;

  const rawTaskMap = new Map();
  const rawDistinctCustomers = new Set();
  const rawDistinctBridgeCustomers = new Set();
  let rawAnswerCount = 0;
  let rawBridgeCount = 0;
  let rawDurationSeconds = 0;
  for (const row of rawCdrRows) {
    rawDistinctCustomers.add(String(row.customerNumber || ""));
    const hasBridge = toInt(row.bridgeDuration) > 0 || toInt(row.bridgeTime) > 0;
    if (String(row.statusCode || "") === "41") {
      rawAnswerCount += 1;
    }
    if (hasBridge) {
      rawBridgeCount += 1;
      rawDistinctBridgeCustomers.add(String(row.customerNumber || ""));
    }
    rawDurationSeconds += toInt(row.bridgeDuration ?? row.totalDuration);
    const key = String(row.taskId || row.taskName || "未命名任务");
    const current =
      rawTaskMap.get(key) || {
        taskId: row.taskId || null,
        taskName: row.taskName || "未命名任务",
        calledCount: 0,
        answerCount: 0,
        bridgeCount: 0,
      };
    current.calledCount += 1;
    if (String(row.statusCode || "") === "41") {
      current.answerCount += 1;
    }
    if (hasBridge) {
      current.bridgeCount += 1;
    }
    rawTaskMap.set(key, current);
  }

  const fallbackTaskRows = Array.from(rawTaskMap.values()).sort(
    (left, right) => right.calledCount - left.calledCount,
  );
  const summarySource = useRawCdrFallback ? "raw_cdr_fallback" : "official_report";
  const topTasks = (useRawCdrFallback ? fallbackTaskRows : taskRows)
    .slice(0, 5)
    .map((item) => ({
      taskId: item.taskId ?? null,
      taskName: item.taskName ?? "未命名任务",
      calledCount: toInt(item.calledCount),
      answerCount: toInt(item.answerCount),
      bridgeCount: toInt(item.bridgeCount),
      answerRate:
        item.answerRate ||
        (toInt(item.calledCount) > 0
          ? `${((toInt(item.answerCount) / toInt(item.calledCount)) * 100).toFixed(2)}%`
          : "0.00%"),
    }));

  const summary = {
    reportDate,
    source: summarySource,
    headline: useRawCdrFallback
      ? "今日官方日报暂未出数，以下基于原始通话记录即时汇总"
      : "今日预测外呼日报已生成",
    totals: useRawCdrFallback
      ? {
          calledCount: rawCdrRows.length,
          answerCount: rawAnswerCount,
          bridgeCount: rawBridgeCount,
          distinctCustomerNumberBridgeCount: rawDistinctBridgeCustomers.size,
          distinctCustomerCount: rawDistinctCustomers.size,
          duration: formatDurationSeconds(rawDurationSeconds),
          answerRate:
            rawCdrRows.length > 0
              ? `${((rawAnswerCount / rawCdrRows.length) * 100).toFixed(2)}%`
              : "0.00%",
          bridgeRate:
            rawCdrRows.length > 0
              ? `${((rawBridgeCount / rawCdrRows.length) * 100).toFixed(2)}%`
              : "0.00%",
        }
      : {
          calledCount,
          answerCount,
          bridgeCount,
          distinctCustomerNumberBridgeCount: toInt(
            officialTotal.distinctCustomerNumberBridgeCount,
          ),
          duration: officialTotal.duration || "00:00:00",
          answerMinutes: toInt(officialTotal.answerMinutes),
          answerRate: officialTotal.answerRate || "0.00%",
          agentAnswerRate: officialTotal.agentAnswerRate || "0.00%",
          harassCount: toInt(officialTotal.harassCount),
          harassRate: officialTotal.harassRate || "0.00%",
          callLossCount: toInt(officialTotal.callLossCount),
          callLossRate: officialTotal.callLossRate || "0.00%",
        },
    topTasks,
  };

  summary.text = [
    `${summary.headline}`,
    `日期：${reportDate}`,
    `外呼总量：${summary.totals.calledCount}`,
    `客户接听：${summary.totals.answerCount}`,
    `双方接通：${summary.totals.bridgeCount}`,
    `接听率：${summary.totals.answerRate}`,
    `通话时长：${summary.totals.duration}`,
    topTasks.length
      ? `重点任务：${topTasks
          .map(
            (item) =>
              `${item.taskName}(外呼${item.calledCount}/接听${item.answerCount}/接通${item.bridgeCount})`,
          )
          .join("；")}`
      : "重点任务：今天还没有有效任务数据",
  ].join("\n");

  return summary;
}

function buildCallInsight({ call, rasrEntry, recordingUrl }) {
  const { transcript, customerSegments, botSegments } = buildConversation(rasrEntry);
  const customerHighlights = summarizeSegments(customerSegments, 3);
  const botHighlights = summarizeSegments(botSegments, 2);
  const durationSeconds = Number(call?.bridgeDuration ?? call?.totalDuration ?? 0);
  const outcome = call?.status
    ? `${call.status}，通话时长约${formatDurationSeconds(durationSeconds)}`
    : `通话时长约${formatDurationSeconds(durationSeconds)}`;

  let headline = "已获取通话录音和转写结果";
  if (durationSeconds > 0 && durationSeconds <= 8) {
    headline = "已接通，但有效对话较短";
  }
  if (!customerHighlights.length && botHighlights.length) {
    headline = "已接通，主要是机器人播报，客户有效发言较少";
  }

  const customerIntent =
    customerHighlights.length > 0
      ? `客户主要提到：${customerHighlights.join("；")}`
      : "客户有效发言较少，暂时看不出明确诉求";
  const botMessage =
    botHighlights.length > 0
      ? `机器人话术重点：${botHighlights.join("；")}`
      : "没有提取到机器人话术重点";
  const nextStep =
    customerHighlights.length > 0
      ? "建议结合完整录音继续判断客户意向和后续跟进动作。"
      : "建议人工复核完整录音，当前文本信息量有限。";

  return {
    headline,
    outcome,
    customerIntent,
    botMessage,
    nextStep,
    recordingUrl: recordingUrl ?? null,
    transcript,
    transcriptText: transcript
      .map((segment) => `${segment.speaker === "bot" ? "机器人" : "客户"}：${segment.text}`)
      .join("\n"),
    customerHighlights,
    botHighlights,
    metrics: {
      transcriptTurns: transcript.length,
      customerTurns: customerSegments.length,
      botTurns: botSegments.length,
      durationSeconds,
    },
  };
}

const server = new McpServer({
  name: "cticloud-local-tool",
  version: "0.1.0",
});

const taskTelEntrySchema = z.object({
  tel: z.union([z.string().min(1), z.number()]),
  backupTels: z.string().optional(),
  property: z.union([z.string(), z.record(z.any())]).optional(),
  priority: z.union([z.number().int(), z.string()]).optional(),
  clid: z.union([z.string(), z.number()]).optional(),
  clidGroup: z.string().optional(),
});

server.tool(
  "cticloud_create_task",
  "创建 CTICloud 外呼任务。默认读取 ~/.openclaw/cticloud.json，可用 dryRun 仅预览请求。",
  {
    name: z.string().min(1),
    description: z.string().optional(),
    ivrId: z.union([z.string(), z.number()]).optional(),
    type: z.number().int().optional(),
    validateType: z.number().int().optional(),
    timestamp: z.union([z.string(), z.number()]).optional(),
    sign: z.string().optional(),
    dryRun: z.boolean().optional(),
  },
  async (args) => {
    const config = readConfig();
    const request = buildCreateTaskRequest(args, config);
    if (args.dryRun) {
      return makeTextResult({
        ok: true,
        dryRun: true,
        action: "createTask",
        request: buildRequestPreview(request),
      });
    }

    const response = await sendJsonRequest(request);
    return makeTextResult({
      ok: true,
      action: "createTask",
      request: buildRequestPreview(request),
      response,
      taskId: findTaskId(response.data),
    });
  },
);

server.tool(
  "cticloud_import_task_tels",
  "向 CTICloud 任务导入号码，并默认设置 importTelAutoStart=1。",
  {
    taskId: z.union([z.string(), z.number()]),
    name: z.string().optional(),
    phones: z.array(z.union([z.string().min(1), z.number(), taskTelEntrySchema])).optional(),
    taskTelList: z.array(taskTelEntrySchema).optional(),
    filePath: z.string().optional(),
    sheetName: z.string().optional(),
    sheetIndex: z.number().int().optional(),
    headerRow: z.number().int().optional(),
    telColumn: z.string().optional(),
    priorityColumn: z.string().optional(),
    clidColumn: z.string().optional(),
    backupTelsColumn: z.string().optional(),
    propertyColumns: z.array(z.string()).optional(),
    fileId: z.union([z.string(), z.number()]).optional(),
    priority: z.union([z.string(), z.number()]).optional(),
    isRepeat: z.number().int().optional(),
    bridgeVoicePath: z.string().optional(),
    bridgeVoiceType: z.union([z.string(), z.number()]).optional(),
    importTelAutoStart: z.number().int().optional(),
    validateType: z.number().int().optional(),
    timestamp: z.union([z.string(), z.number()]).optional(),
    sign: z.string().optional(),
    dryRun: z.boolean().optional(),
  },
  async (args) => {
    const config = readConfig();
    const request = buildImportTaskRequest(args, config);
    if (args.dryRun) {
      return makeTextResult({
        ok: true,
        dryRun: true,
        action: "importTaskTel",
        request: buildRequestPreview(request),
      });
    }

    const response = await sendJsonRequest(request);
    return makeTextResult({
      ok: true,
      action: "importTaskTel",
      request: buildRequestPreview(request),
      response,
    });
  },
);

server.tool(
  "cticloud_launch_predictive_task",
  "串联创建任务和导入号码两个动作；导入时默认 importTelAutoStart=1。",
  {
    name: z.string().min(1),
    phones: z.array(z.union([z.string().min(1), z.number(), taskTelEntrySchema])).optional(),
    taskTelList: z.array(taskTelEntrySchema).optional(),
    filePath: z.string().optional(),
    sheetName: z.string().optional(),
    sheetIndex: z.number().int().optional(),
    headerRow: z.number().int().optional(),
    telColumn: z.string().optional(),
    priorityColumn: z.string().optional(),
    clidColumn: z.string().optional(),
    backupTelsColumn: z.string().optional(),
    propertyColumns: z.array(z.string()).optional(),
    description: z.string().optional(),
    ivrId: z.union([z.string(), z.number()]).optional(),
    type: z.number().int().optional(),
    fileId: z.union([z.string(), z.number()]).optional(),
    priority: z.union([z.string(), z.number()]).optional(),
    isRepeat: z.number().int().optional(),
    bridgeVoicePath: z.string().optional(),
    bridgeVoiceType: z.union([z.string(), z.number()]).optional(),
    importTelAutoStart: z.number().int().optional(),
    createTimestamp: z.union([z.string(), z.number()]).optional(),
    importTimestamp: z.union([z.string(), z.number()]).optional(),
    createSign: z.string().optional(),
    importSign: z.string().optional(),
    dryRun: z.boolean().optional(),
  },
  async (args) => {
    const config = readConfig();
    const createRequest = buildCreateTaskRequest(
      {
        name: args.name,
        description: args.description,
        ivrId: args.ivrId,
        type: args.type,
        timestamp: args.createTimestamp,
        sign: args.createSign,
      },
      config,
    );

    if (args.dryRun) {
      const importRequest = buildImportTaskRequest(
        {
          taskId: "__TASK_ID_FROM_CREATE__",
          name: args.name,
          phones: args.phones,
          taskTelList: args.taskTelList,
          filePath: args.filePath,
          sheetName: args.sheetName,
          sheetIndex: args.sheetIndex,
          headerRow: args.headerRow,
          telColumn: args.telColumn,
          priorityColumn: args.priorityColumn,
          clidColumn: args.clidColumn,
          backupTelsColumn: args.backupTelsColumn,
          propertyColumns: args.propertyColumns,
          fileId: args.fileId,
          priority: args.priority,
          isRepeat: args.isRepeat,
          bridgeVoicePath: args.bridgeVoicePath,
          bridgeVoiceType: args.bridgeVoiceType,
          importTelAutoStart: args.importTelAutoStart,
          timestamp: args.importTimestamp,
          sign: args.importSign,
        },
        config,
      );

      return makeTextResult({
        ok: true,
        dryRun: true,
        action: "launchPredictiveTask",
        createTask: buildRequestPreview(createRequest),
        importTaskTel: buildRequestPreview(importRequest),
      });
    }

    const createResponse = await sendJsonRequest(createRequest);
    const taskId = findTaskId(createResponse.data);
    if (!taskId) {
      throw new Error(
        `Task created but no taskId was found in the response: ${JSON.stringify(createResponse.data)}`,
      );
    }

    const importRequest = buildImportTaskRequest(
      {
        taskId,
        name: args.name,
        phones: args.phones,
        taskTelList: args.taskTelList,
        filePath: args.filePath,
        sheetName: args.sheetName,
        sheetIndex: args.sheetIndex,
        headerRow: args.headerRow,
        telColumn: args.telColumn,
        priorityColumn: args.priorityColumn,
        clidColumn: args.clidColumn,
        backupTelsColumn: args.backupTelsColumn,
        propertyColumns: args.propertyColumns,
        fileId: args.fileId,
        priority: args.priority,
        isRepeat: args.isRepeat,
        bridgeVoicePath: args.bridgeVoicePath,
        bridgeVoiceType: args.bridgeVoiceType,
        importTelAutoStart: args.importTelAutoStart,
        timestamp: args.importTimestamp,
        sign: args.importSign,
      },
      config,
    );
    const importResponse = await sendJsonRequest(importRequest);

    return makeTextResult({
      ok: true,
      action: "launchPredictiveTask",
      taskId,
      createTask: {
        request: buildRequestPreview(createRequest),
        response: createResponse,
      },
      importTaskTel: {
        request: buildRequestPreview(importRequest),
        response: importResponse,
      },
    });
  },
);

server.tool(
  "cticloud_preview_outcall",
  "调用 CTICloud 座席外呼 previewOutcall 接口。",
  {
    tel: z.string().min(1),
    cno: z.string().optional(),
    departmentId: z.string().optional(),
    validateType: z.number().int().optional(),
    timestamp: z.union([z.string(), z.number()]).optional(),
    sign: z.string().optional(),
    dryRun: z.boolean().optional(),
  },
  async (args) => {
    const config = readConfig();
    const request = buildPreviewOutcallRequest(args, config);
    if (args.dryRun) {
      return makeTextResult({
        ok: true,
        dryRun: true,
        action: "previewOutcall",
        request: buildRequestPreview(request),
      });
    }

    const response = await sendJsonRequest(request);
    return makeTextResult({
      ok: true,
      action: "previewOutcall",
      request: buildRequestPreview(request),
      response,
    });
  },
);

server.tool(
  "cticloud_agent_login",
  "调用 CTICloud 座席上线接口。",
  {
    cno: z.string().min(1),
    bindTel: z.union([z.string(), z.number()]).optional(),
    bindType: z.number().int().optional(),
    loginStatus: z.number().int().optional(),
    pauseDescription: z.string().optional(),
    departmentId: z.string().optional(),
    validateType: z.number().int().optional(),
    timestamp: z.union([z.string(), z.number()]).optional(),
    sign: z.string().optional(),
    dryRun: z.boolean().optional(),
  },
  async (args) => {
    const config = readConfig();
    const request = buildAgentLoginRequest(args, config);
    if (args.dryRun) {
      return makeTextResult({
        ok: true,
        dryRun: true,
        action: "agentLogin",
        request: buildRequestPreview(request),
      });
    }

    const response = await sendJsonRequest(request);
    return makeTextResult({
      ok: true,
      action: "agentLogin",
      request: buildRequestPreview(request),
      response,
    });
  },
);

server.tool(
  "cticloud_agent_logout",
  "调用 CTICloud 座席下线接口。",
  {
    cno: z.string().min(1),
    removeBinding: z.number().int().optional(),
    isKickout: z.number().int().optional(),
    ignoreOffline: z.number().int().optional(),
    departmentId: z.string().optional(),
    validateType: z.number().int().optional(),
    timestamp: z.union([z.string(), z.number()]).optional(),
    sign: z.string().optional(),
    dryRun: z.boolean().optional(),
  },
  async (args) => {
    const config = readConfig();
    const request = buildAgentLogoutRequest(args, config);
    if (args.dryRun) {
      return makeTextResult({
        ok: true,
        dryRun: true,
        action: "agentLogout",
        request: buildRequestPreview(request),
      });
    }

    const response = await sendJsonRequest(request);
    return makeTextResult({
      ok: true,
      action: "agentLogout",
      request: buildRequestPreview(request),
      response,
    });
  },
);

server.tool(
  "cticloud_agent_pause",
  "调用 CTICloud 座席置忙接口。",
  {
    cno: z.string().min(1),
    type: z.number().int().optional(),
    description: z.string().optional(),
    departmentId: z.string().optional(),
    validateType: z.number().int().optional(),
    timestamp: z.union([z.string(), z.number()]).optional(),
    sign: z.string().optional(),
    dryRun: z.boolean().optional(),
  },
  async (args) => {
    const config = readConfig();
    const request = buildAgentPauseRequest(args, config);
    if (args.dryRun) {
      return makeTextResult({
        ok: true,
        dryRun: true,
        action: "agentPause",
        request: buildRequestPreview(request),
      });
    }

    const response = await sendJsonRequest(request);
    return makeTextResult({
      ok: true,
      action: "agentPause",
      request: buildRequestPreview(request),
      response,
    });
  },
);

server.tool(
  "cticloud_agent_unpause",
  "调用 CTICloud 座席置闲接口。",
  {
    cno: z.string().min(1),
    departmentId: z.string().optional(),
    validateType: z.number().int().optional(),
    timestamp: z.union([z.string(), z.number()]).optional(),
    sign: z.string().optional(),
    dryRun: z.boolean().optional(),
  },
  async (args) => {
    const config = readConfig();
    const request = buildAgentUnpauseRequest(args, config);
    if (args.dryRun) {
      return makeTextResult({
        ok: true,
        dryRun: true,
        action: "agentUnpause",
        request: buildRequestPreview(request),
      });
    }

    const response = await sendJsonRequest(request);
    return makeTextResult({
      ok: true,
      action: "agentUnpause",
      request: buildRequestPreview(request),
      response,
    });
  },
);

server.tool(
  "cticloud_agent_transfer",
  "调用 CTICloud 座席转移接口。",
  {
    cno: z.string().optional(),
    uniqueId: z.string().optional(),
    requestUniqueId: z.string().optional(),
    objectType: z.number().int(),
    transferObject: z.union([z.string(), z.number()]),
    transferVariables: z.union([z.string(), z.array(z.any())]).optional(),
    transferDialSayAgent: z.number().int().optional(),
    transferDialAgentHold: z.number().int().optional(),
    isInvestigation: z.number().int().optional(),
    departmentId: z.string().optional(),
    validateType: z.number().int().optional(),
    timestamp: z.union([z.string(), z.number()]).optional(),
    sign: z.string().optional(),
    dryRun: z.boolean().optional(),
  },
  async (args) => {
    const config = readConfig();
    const request = buildAgentTransferRequest(args, config);
    if (args.dryRun) {
      return makeTextResult({
        ok: true,
        dryRun: true,
        action: "agentTransfer",
        request: buildRequestPreview(request),
      });
    }

    const response = await sendJsonRequest(request);
    return makeTextResult({
      ok: true,
      action: "agentTransfer",
      request: buildRequestPreview(request),
      response,
    });
  },
);

server.tool(
  "cticloud_list_tasks",
  "查询 CTICloud 外呼任务列表。默认查询当前配置对应的任务类型。",
  {
    type: z.number().int().optional(),
    name: z.string().optional(),
    status: z.number().int().optional(),
    autoStart: z.number().int().optional(),
    autoStop: z.number().int().optional(),
    timeType: z.number().int().optional(),
    startTime: z.string().optional(),
    endTime: z.string().optional(),
    start: z.number().int().optional(),
    limit: z.number().int().positive().optional(),
    validateType: z.number().int().optional(),
    timestamp: z.union([z.string(), z.number()]).optional(),
    sign: z.string().optional(),
    dryRun: z.boolean().optional(),
  },
  async (args) => {
    const config = readConfig();
    const request = buildTaskQueryRequest(args, config);
    if (args.dryRun) {
      return makeTextResult({
        ok: true,
        dryRun: true,
        action: "listTasks",
        request: buildRequestPreview(request),
      });
    }

    const response = await sendJsonRequest(request);
    const tasks = asArray(response?.data?.data?.taskProperties)
      .map(normalizeTaskProperty)
      .filter(Boolean)
      .sort((left, right) => {
        const leftTime = Date.parse(left?.createTime || left?.startTime || "") || 0;
        const rightTime = Date.parse(right?.createTime || right?.startTime || "") || 0;
        return rightTime - leftTime;
      });

    return makeTextResult({
      ok: true,
      action: "listTasks",
      request: buildRequestPreview(request),
      response,
      totalCount: tasks.length,
      tasks,
    });
  },
);

server.tool(
  "cticloud_get_task_info",
  "根据任务 ID 获取单个 CTICloud 外呼任务详情。",
  {
    taskId: z.union([z.string(), z.number()]),
    validateType: z.number().int().optional(),
    timestamp: z.union([z.string(), z.number()]).optional(),
    sign: z.string().optional(),
    dryRun: z.boolean().optional(),
  },
  async (args) => {
    const config = readConfig();
    const request = buildTaskGetRequest(args, config);
    if (args.dryRun) {
      return makeTextResult({
        ok: true,
        dryRun: true,
        action: "getTaskInfo",
        request: buildRequestPreview(request),
      });
    }

    const response = await sendJsonRequest(request);
    const task = normalizeTaskProperty(
      response?.data?.data?.taskProperty || response?.data?.data,
    );

    return makeTextResult({
      ok: true,
      action: "getTaskInfo",
      request: buildRequestPreview(request),
      response,
      task,
    });
  },
);

server.tool(
  "cticloud_query_predictive_calls",
  "查询 CTICloud 预测式外呼通话记录。",
  {
    phone: z.string().optional(),
    customerNumber: z.string().optional(),
    taskId: z.union([z.string(), z.number()]).optional(),
    taskFileId: z.union([z.string(), z.number()]).optional(),
    uniqueId: z.string().optional(),
    requestUniqueId: z.string().optional(),
    startTime: z.union([z.string(), z.number()]).optional(),
    endTime: z.union([z.string(), z.number()]).optional(),
    start: z.number().int().optional(),
    limit: z.number().int().positive().optional(),
    validateType: z.number().int().optional(),
    timestamp: z.union([z.string(), z.number()]).optional(),
    sign: z.string().optional(),
    dryRun: z.boolean().optional(),
  },
  async (args) => {
    const config = readConfig();
    const request = buildPredictiveCallQueryRequest(args, config);
    if (args.dryRun) {
      return makeTextResult({
        ok: true,
        dryRun: true,
        action: "predictiveCallQuery",
        request: buildRequestPreview(request),
      });
    }

    const response = await sendJsonRequest(request);
    const rows = asArray(response?.data?.data)
      .slice()
      .sort((left, right) => Number(right?.startTime ?? 0) - Number(left?.startTime ?? 0));

    return makeTextResult({
      ok: true,
      action: "predictiveCallQuery",
      request: buildRequestPreview(request),
      response,
      rows,
      latest: rows[0] ?? null,
    });
  },
);

server.tool(
  "cticloud_get_recording_url",
  "根据 CTICloud 录音文件名获取录音试听或下载地址。",
  {
    recordFile: z.string().min(1),
    recordType: z.string().optional(),
    recordFormat: z.number().int().optional(),
    callType: z.number().int().optional(),
    recordSide: z.number().int().optional(),
    download: z.number().int().optional(),
    validateType: z.number().int().optional(),
    timestamp: z.union([z.string(), z.number()]).optional(),
    sign: z.string().optional(),
    dryRun: z.boolean().optional(),
  },
  async (args) => {
    const config = readConfig();
    const request = buildRecordUrlRequest(args, config);
    if (args.dryRun) {
      return makeTextResult({
        ok: true,
        dryRun: true,
        action: "getRecordingUrl",
        request: buildRequestPreview(request),
      });
    }

    const response = await sendJsonRequest(request);
    return makeTextResult({
      ok: true,
      action: "getRecordingUrl",
      request: buildRequestPreview(request),
      response,
      recordingUrl: response?.data?.data ?? null,
    });
  },
);

server.tool(
  "cticloud_get_rasr_transcript",
  "根据 uniqueId 获取 CTICloud RASR 转写结果，并整理成对话时间线。",
  {
    uniqueId: z.string().min(1),
    validateType: z.number().int().optional(),
    timestamp: z.union([z.string(), z.number()]).optional(),
    sign: z.string().optional(),
    dryRun: z.boolean().optional(),
  },
  async (args) => {
    const config = readConfig();
    const request = buildRasrQueryRequest(args, config);
    if (args.dryRun) {
      return makeTextResult({
        ok: true,
        dryRun: true,
        action: "getRasrTranscript",
        request: buildRequestPreview(request),
      });
    }

    const response = await sendJsonRequest(request);
    const rasrRows = asArray(response?.data?.data);
    const latest = rasrRows[0] ?? null;
    const conversation = latest ? buildConversation(latest) : null;

    return makeTextResult({
      ok: true,
      action: "getRasrTranscript",
      request: buildRequestPreview(request),
      response,
      latest,
      conversation,
      transcriptText: conversation
        ? conversation.transcript
            .map((segment) => `${segment.speaker === "bot" ? "机器人" : "客户"}：${segment.text}`)
            .join("\n")
        : "",
    });
  },
);

server.tool(
  "cticloud_summarize_predictive_call",
  "查找最近一通预测式外呼，返回录音地址、转写内容和核心摘要。",
  {
    phone: z.string().optional(),
    customerNumber: z.string().optional(),
    uniqueId: z.string().optional(),
    requestUniqueId: z.string().optional(),
    taskId: z.union([z.string(), z.number()]).optional(),
    startTime: z.union([z.string(), z.number()]).optional(),
    endTime: z.union([z.string(), z.number()]).optional(),
    limit: z.number().int().positive().optional(),
    includeRecordingUrl: z.boolean().optional(),
    validateType: z.number().int().optional(),
    timestamp: z.union([z.string(), z.number()]).optional(),
    sign: z.string().optional(),
    dryRun: z.boolean().optional(),
  },
  async (args) => {
    const config = readConfig();
    const includeRecordingUrl = args.includeRecordingUrl ?? true;
    const queryRequest = buildPredictiveCallQueryRequest(
      {
        ...args,
        limit: args.limit ?? 10,
      },
      config,
    );

    if (args.dryRun) {
      return makeTextResult({
        ok: true,
        dryRun: true,
        action: "summarizePredictiveCall",
        predictiveCallQuery: buildRequestPreview(queryRequest),
      });
    }

    const queryResponse = await sendJsonRequest(queryRequest);
    const rows = asArray(queryResponse?.data?.data)
      .slice()
      .sort((left, right) => Number(right?.startTime ?? 0) - Number(left?.startTime ?? 0));
    const call = rows[0];

    if (!call) {
      throw new Error("No predictive call record matched the given filters.");
    }

    let recordingUrl = null;
    const recordEntry = asArray(call.recordFile)[0] ?? null;
    if (includeRecordingUrl && recordEntry?.file) {
      const recordRequest = buildRecordUrlRequest(
        {
          recordFile: recordEntry.file,
          recordFormat: 0,
        },
        config,
      );
      const recordResponse = await sendJsonRequest(recordRequest);
      recordingUrl = recordResponse?.data?.data ?? null;
    }

    const rasrRequest = buildRasrQueryRequest(
      {
        uniqueId: call.uniqueId,
      },
      config,
    );
    const rasrResponse = await sendJsonRequest(rasrRequest);
    const rasrEntry = asArray(rasrResponse?.data?.data)[0] ?? null;
    const insight = buildCallInsight({
      call,
      rasrEntry,
      recordingUrl,
    });

    return makeTextResult({
      ok: true,
      action: "summarizePredictiveCall",
      matchedCall: call,
      recording: {
        recordFile: recordEntry?.file ?? null,
        recordingUrl,
      },
      rasr: {
        latest: rasrEntry,
        response: rasrResponse,
      },
      insight,
    });
  },
);

server.tool(
  "cticloud_predictive_daily_report",
  "获取预测式外呼日报。默认查询今天；若官方日报暂未出数，会回退到原始通话记录做即时汇总。",
  {
    date: z.string().optional(),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    timeRangeType: z.number().int().optional(),
    taskIds: z.array(z.union([z.string(), z.number()])).optional(),
    start: z.number().int().optional(),
    limit: z.number().int().positive().optional(),
    includeRawFallback: z.boolean().optional(),
    validateType: z.number().int().optional(),
    timestamp: z.union([z.string(), z.number()]).optional(),
    sign: z.string().optional(),
    dryRun: z.boolean().optional(),
  },
  async (args) => {
    const config = readConfig();
    const reportRequest = buildPredictiveDailyReportRequest(args, config);
    if (args.dryRun) {
      return makeTextResult({
        ok: true,
        dryRun: true,
        action: "predictiveDailyReport",
        request: buildRequestPreview(reportRequest),
      });
    }

    const reportResponse = await sendJsonRequest(reportRequest);
    const reportData = reportResponse?.data?.data || {};
    const reportDate = String(args.date || args.startDate || getLocalDateString());

    let rawCdrRows = [];
    const includeRawFallback = args.includeRawFallback ?? true;
    const officialCalledCount = toInt(reportData?.totalStatistic?.calledCount);
    if (includeRawFallback && officialCalledCount === 0 && String(args.timeRangeType ?? 1) === "1") {
      const { startTime, endTime } = getDateRangeForLocalDay(reportDate);
      const rawRequest = buildPredictiveCallQueryRequest(
        {
          startTime,
          endTime,
          start: 0,
          limit: 1000,
        },
        config,
      );
      const rawResponse = await sendJsonRequest(rawRequest);
      rawCdrRows = asArray(rawResponse?.data?.data);

      return makeTextResult({
        ok: true,
        action: "predictiveDailyReport",
        request: buildRequestPreview(reportRequest),
        response: reportResponse,
        rawCdrFallback: {
          request: buildRequestPreview(rawRequest),
          rows: rawCdrRows,
        },
        summary: buildDailyReportSummary({
          reportDate,
          reportData,
          rawCdrRows,
        }),
      });
    }

    return makeTextResult({
      ok: true,
      action: "predictiveDailyReport",
      request: buildRequestPreview(reportRequest),
      response: reportResponse,
      summary: buildDailyReportSummary({
        reportDate,
        reportData,
        rawCdrRows,
      }),
    });
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
