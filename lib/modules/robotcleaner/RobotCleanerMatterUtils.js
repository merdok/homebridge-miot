const MATTER_RVC_RUN_MODES = {
  IDLE: 0,
  CLEANING: 1
};

const MATTER_RVC_CLEAN_MODES = {
  VACUUM: 0,
  MOP: 1,
  VACUUM_MOP: 2,
  AUTO: 3
};

const MATTER_RVC_OPERATIONAL_STATES = {
  STOPPED: 0,
  RUNNING: 1,
  PAUSED: 2,
  ERROR: 3,
  SEEKING_CHARGER: 64,
  CHARGING: 65,
  DOCKED: 66,
  EMPTYING_DUST_BIN: 67,
  CLEANING_MOP: 68,
  FILLING_WATER_TANK: 69,
  UPDATING_MAPS: 70
};

const MATTER_RVC_ERROR_STATES = {
  NO_ERROR: 0,
  UNABLE_TO_START_OR_RESUME: 1,
  UNABLE_TO_COMPLETE_OPERATION: 2,
  COMMAND_INVALID_IN_STATE: 3,
  FAILED_TO_FIND_CHARGING_DOCK: 64,
  STUCK: 65,
  DUST_BIN_MISSING: 66,
  DUST_BIN_FULL: 67,
  WATER_TANK_EMPTY: 68,
  WATER_TANK_MISSING: 69,
  WATER_TANK_LID_OPEN: 70,
  MOP_CLEANING_PAD_MISSING: 71,
  LOW_BATTERY: 72,
  CANNOT_REACH_TARGET_AREA: 73,
  DIRTY_WATER_TANK_FULL: 74,
  DIRTY_WATER_TANK_MISSING: 75,
  WHEELS_JAMMED: 76,
  BRUSH_JAMMED: 77,
  NAVIGATION_SENSOR_OBSCURED: 78
};

const MATTER_MANUFACTURER_ERROR_ID_MIN = 128;
const MATTER_MANUFACTURER_ERROR_ID_MAX = 191;
const MATTER_ERROR_STRING_MAX_BYTES = 64;

const FAULT_DESCRIPTION_ERROR_MATCHERS = [
  [/dirty\s*water.*full|sewage.*full|waste\s*water.*full/i, MATTER_RVC_ERROR_STATES.DIRTY_WATER_TANK_FULL],
  [/dirty\s*water.*(missing|absent|not\s*installed)|no\s*dirty\s*water|sewage.*missing/i, MATTER_RVC_ERROR_STATES.DIRTY_WATER_TANK_MISSING],
  [/(water\s*tank|water\s*box|waterbox).*empty|clean\s*water.*empty/i, MATTER_RVC_ERROR_STATES.WATER_TANK_EMPTY],
  [/(water\s*tank|water\s*box|waterbox|tankbox).*(missing|absent|not\s*installed)|no\s*(water\s*)?tank/i, MATTER_RVC_ERROR_STATES.WATER_TANK_MISSING],
  [/(water\s*tank|water\s*box).*lid/i, MATTER_RVC_ERROR_STATES.WATER_TANK_LID_OPEN],
  [/mop.*(missing|absent|not\s*installed)|no\s*mop/i, MATTER_RVC_ERROR_STATES.MOP_CLEANING_PAD_MISSING],
  [/(dust\s*bin|dustbin|garbage|box).*(missing|out|absent|not\s*installed)|no\s*(dust\s*)?box/i, MATTER_RVC_ERROR_STATES.DUST_BIN_MISSING],
  [/(dust\s*bin|dustbin|garbage|box).*full/i, MATTER_RVC_ERROR_STATES.DUST_BIN_FULL],
  [/find\s*charge|charging\s*dock|charge\s*failed|dock.*fail/i, MATTER_RVC_ERROR_STATES.FAILED_TO_FIND_CHARGING_DOCK],
  [/stuck|trapped/i, MATTER_RVC_ERROR_STATES.STUCK],
  [/low\s*battery|battery\s*low/i, MATTER_RVC_ERROR_STATES.LOW_BATTERY],
  [/cannot\s*(arrive|reach)|unreachable/i, MATTER_RVC_ERROR_STATES.CANNOT_REACH_TARGET_AREA],
  [/wheel/i, MATTER_RVC_ERROR_STATES.WHEELS_JAMMED],
  [/brush/i, MATTER_RVC_ERROR_STATES.BRUSH_JAMMED],
  [/lidar|laser|navigation|cliff|sensor/i, MATTER_RVC_ERROR_STATES.NAVIGATION_SENSOR_OBSCURED]
];

const MATTER_RVC_RUN_MODE_TAGS = {
  IDLE: 16384,
  CLEANING: 16385,
  MAPPING: 16386
};

const MATTER_RVC_CLEAN_MODE_TAGS = {
  AUTO: 0,
  DEEP_CLEAN: 16384,
  VACUUM: 16385,
  MOP: 16386
};

const MATTER_BATTERY_CHARGE_LEVELS = {
  OK: 0,
  WARNING: 1,
  CRITICAL: 2
};

const BATTERY_WARNING_THRESHOLD = 20;
const BATTERY_CRITICAL_THRESHOLD = 10;
const AREA_ID_MIN = 1;
const AREA_ID_MAX = 65534;
const OPERATIONAL_STATE_FLAGS = [
  ['hasFault', MATTER_RVC_OPERATIONAL_STATES.ERROR],
  ['isError', MATTER_RVC_OPERATIONAL_STATES.ERROR],
  ['isWorking', MATTER_RVC_OPERATIONAL_STATES.RUNNING],
  ['isPaused', MATTER_RVC_OPERATIONAL_STATES.PAUSED],
  ['isGoCharging', MATTER_RVC_OPERATIONAL_STATES.SEEKING_CHARGER],
  ['isFullyCharged', MATTER_RVC_OPERATIONAL_STATES.DOCKED],
  ['isCharging', MATTER_RVC_OPERATIONAL_STATES.CHARGING],
  ['isDocked', MATTER_RVC_OPERATIONAL_STATES.DOCKED],
  ['isEmptyingDustBin', MATTER_RVC_OPERATIONAL_STATES.EMPTYING_DUST_BIN],
  ['isCleaningMop', MATTER_RVC_OPERATIONAL_STATES.CLEANING_MOP],
  ['isUpdatingMaps', MATTER_RVC_OPERATIONAL_STATES.UPDATING_MAPS]
];

function clampBatteryPercent(value) {
  const numericValue = Number(value);
  return Math.round(Number.isFinite(numericValue) ? Math.min(100, Math.max(0, numericValue)) : 0);
}

function batteryPercentToMatter(value) {
  return clampBatteryPercent(value) * 2;
}

function batteryChargeLevel(value) {
  const percent = clampBatteryPercent(value);
  if (percent <= BATTERY_CRITICAL_THRESHOLD) {
    return MATTER_BATTERY_CHARGE_LEVELS.CRITICAL;
  }
  if (percent <= BATTERY_WARNING_THRESHOLD) {
    return MATTER_BATTERY_CHARGE_LEVELS.WARNING;
  }
  return MATTER_BATTERY_CHARGE_LEVELS.OK;
}

function matterOperationalStateFromFlags(flags = {}) {
  const state = OPERATIONAL_STATE_FLAGS.find(([flag]) => flags[flag]);
  return state ? state[1] : MATTER_RVC_OPERATIONAL_STATES.STOPPED;
}

function truncateMatterString(value, maxBytes = MATTER_ERROR_STRING_MAX_BYTES) {
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();
  if (!trimmed.length) {
    return undefined;
  }

  if (Buffer.byteLength(trimmed, 'utf8') <= maxBytes) {
    return trimmed;
  }

  let result = '';
  let byteLength = 0;
  for (const char of trimmed) {
    const charBytes = Buffer.byteLength(char, 'utf8');
    if (byteLength + charBytes > maxBytes) {
      break;
    }
    result += char;
    byteLength += charBytes;
  }

  return result || undefined;
}

function normalizeMatterOperationalError(error, { includeClears = false, fallbackErrorStateId = MATTER_RVC_ERROR_STATES.NO_ERROR } = {}) {
  const rawId = error && typeof error === 'object' ? Number(error.errorStateId) : Number(error);
  const errorStateId = Number.isInteger(rawId) && rawId >= 0 && rawId <= 255 ? rawId : fallbackErrorStateId;
  const isManufacturerError = errorStateId >= MATTER_MANUFACTURER_ERROR_ID_MIN && errorStateId <= MATTER_MANUFACTURER_ERROR_ID_MAX;
  const label = isManufacturerError ? truncateMatterString(error?.errorStateLabel) : undefined;
  const details = truncateMatterString(error?.errorStateDetails);

  // errorStateId must be written before errorStateLabel because Matter.js validates
  // ErrorStateLabel conformance (128 <= ErrorStateID <= 191) per-field as it patches.
  const normalized = { errorStateId };

  if (label !== undefined) {
    normalized.errorStateLabel = label;
  } else if (includeClears) {
    normalized.errorStateLabel = undefined;
  }

  if (details !== undefined) {
    normalized.errorStateDetails = details;
  } else if (includeClears) {
    normalized.errorStateDetails = undefined;
  }

  return normalized;
}

function matterOperationalErrorFromFault({ fault, faultDescription, reachable = true } = {}) {
  if (!reachable) {
    return {
      errorStateId: MATTER_RVC_ERROR_STATES.UNABLE_TO_START_OR_RESUME,
      errorStateDetails: 'Robot cleaner is not reachable'
    };
  }

  const description = truncateMatterString(faultDescription);
  if (description) {
    const matched = FAULT_DESCRIPTION_ERROR_MATCHERS.find(([pattern]) => pattern.test(description));
    return {
      errorStateId: matched ? matched[1] : MATTER_RVC_ERROR_STATES.UNABLE_TO_START_OR_RESUME,
      errorStateDetails: description
    };
  }

  const numericFault = Number(fault);
  if (Number.isFinite(numericFault) && numericFault > 0) {
    return {
      errorStateId: MATTER_RVC_ERROR_STATES.UNABLE_TO_START_OR_RESUME,
      errorStateDetails: `Fault code ${numericFault}`
    };
  }

  return {
    errorStateId: MATTER_RVC_ERROR_STATES.UNABLE_TO_START_OR_RESUME
  };
}

function stableAreaId(id, usedAreaIds = new Set()) {
  let numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId < AREA_ID_MIN || numericId > AREA_ID_MAX) {
    numericId = _hashToMatterAreaId(String(id));
  }

  while (usedAreaIds.has(numericId)) {
    numericId = numericId >= AREA_ID_MAX ? AREA_ID_MIN : numericId + 1;
  }

  usedAreaIds.add(numericId);
  return numericId;
}

function normalizeMatterRooms(discoveredRooms = [], configuredRooms = []) {
  const roomById = new Map();

  _normalizeRoomInput(discoveredRooms).forEach((room) => {
    roomById.set(room.id, room);
  });

  _normalizeRoomInput(configuredRooms).forEach((room) => {
    const existingRoom = roomById.get(room.id) || {};
    roomById.set(room.id, _mergeDefinedRoomFields(existingRoom, room));
  });

  const usedAreaIds = new Set();
  return Array.from(roomById.values())
    .filter(room => room.id != null && String(room.id).length > 0)
    .map((room) => {
      const id = String(room.id);
      return {
        areaId: stableAreaId(room.areaId || id, usedAreaIds),
        vendorId: id,
        mapId: room.mapId == null || room.mapId === '' ? null : String(room.mapId),
        ...(room.mapName ? { mapName: room.mapName } : {}),
        name: room.name || `Room ${id}`,
        areaType: Number.isInteger(Number(room.areaType)) ? Number(room.areaType) : 0
      };
    });
}

function matterMapsFromRooms(rooms = []) {
  return _createMatterMapContext(rooms).maps;
}

function matterAreasFromRooms(rooms = []) {
  const mapContext = _createMatterMapContext(rooms);
  const fallbackMapId = mapContext.maps.length > 0 ? mapContext.maps[0].mapId : null;

  return rooms.map((room) => ({
    areaId: room.areaId,
    mapId: fallbackMapId == null ? null : mapContext.mapIdByKey.get(String(room.mapId)) ?? fallbackMapId,
    areaInfo: {
      locationInfo: {
        locationName: room.name,
        floorNumber: 0,
        areaType: room.areaType
      },
      landmarkInfo: null
    }
  }));
}

function parseRoomsFromUnknownPayload(payload) {
  const parsedPayload = _parseMaybeJson(payload);
  const rooms = [];

  _extractRooms(parsedPayload, rooms);

  return _dedupeRooms(rooms);
}

function parseMapIdsFromUnknownPayload(payload) {
  const currentMapIds = [];
  const otherMapIds = [];

  _extractMapIds(_parseMaybeJson(payload), currentMapIds, otherMapIds);

  return [...new Set([...currentMapIds, ...otherMapIds].filter(mapId => mapId != null && mapId !== '').map(String))];
}

function _normalizeRoomInput(rooms) {
  if (!Array.isArray(rooms)) {
    return [];
  }

  return rooms
    .map(room => _normalizeRoom(room))
    .filter(room => room && room.id != null && String(room.id).length > 0);
}

function _normalizeRoom(room) {
  if (Array.isArray(room)) {
    const id = room.length > 1 && _looksLikeVendorRoomId(room[1]) ? room[1] : room[0];
    const name = typeof room[3] === 'string' ? room[3] : (typeof room[2] === 'string' ? room[2] : undefined);
    return {
      id: id == null ? null : String(id),
      name
    };
  }

  if (room && typeof room === 'object') {
    const id = room.id ?? room.roomId ?? room.room_id ?? room.segmentId ?? room.segment_id ?? room.rid;
    const name = room.name ?? room.roomName ?? room.room_name ?? room.label;
    return {
      id: id == null ? null : String(id),
      name: name == null ? undefined : String(name),
      mapId: room.mapId ?? room.map_id,
      mapName: room.mapName ?? room.map_name,
      areaId: room.areaId ?? room.area_id,
      areaType: room.areaType ?? room.area_type
    };
  }

  if (room != null) {
    return {
      id: String(room)
    };
  }

  return null;
}

function _extractRooms(value, rooms) {
  if (value == null) {
    return;
  }

  const parsedValue = _parseMaybeJson(value);
  if (parsedValue !== value) {
    _extractRooms(parsedValue, rooms);
    return;
  }

  if (Array.isArray(value)) {
    if (value.length > 0 && value.every(item => typeof item !== 'object' || item === null)) {
      const normalizedRoom = _normalizeRoom(value);
      if (normalizedRoom) {
        rooms.push(normalizedRoom);
      }
      return;
    }
    value.forEach(item => _extractRooms(item, rooms));
    return;
  }

  if (typeof value === 'object') {
    const normalizedRoom = _normalizeRoom(value);
    if (normalizedRoom && (value.name || value.roomName || value.room_name || value.id || value.roomId || value.room_id)) {
      rooms.push(normalizedRoom);
    }

    Object.keys(value).forEach((key) => {
      if (['result', 'out', 'data', 'list', 'rooms', 'roomList', 'room_list', 'roomData', 'room_data', 'areas', 'segments', 'value'].includes(key)) {
        _extractRooms(value[key], rooms);
      }
    });
  }
}

function _extractMapIds(value, currentMapIds, otherMapIds) {
  if (value == null) {
    return;
  }

  const parsedValue = _parseMaybeJson(value);
  if (parsedValue !== value) {
    _extractMapIds(parsedValue, currentMapIds, otherMapIds);
    return;
  }

  if (Array.isArray(value)) {
    value.forEach(item => _extractMapIds(item, currentMapIds, otherMapIds));
    return;
  }

  if (typeof value === 'object') {
    const mapId = value.mapId ?? value.map_id ?? value.id;
    if (mapId != null && _looksLikeMapEntry(value)) {
      (value.cur === true || value.current === true ? currentMapIds : otherMapIds).push(mapId);
    }

    Object.keys(value).forEach((key) => {
      if (['result', 'out', 'data', 'list', 'maps', 'mapList', 'map_list', 'value'].includes(key)) {
        _extractMapIds(value[key], currentMapIds, otherMapIds);
      }
    });
  }
}

function _looksLikeMapEntry(value) {
  return value.mapId != null ||
    value.map_id != null ||
    value.cur != null ||
    value.current != null ||
    value.mapName != null ||
    value.map_name != null;
}

function _mergeDefinedRoomFields(existingRoom, overrideRoom) {
  const mergedRoom = { ...existingRoom };
  Object.keys(overrideRoom).forEach((key) => {
    if (overrideRoom[key] !== undefined) {
      mergedRoom[key] = overrideRoom[key];
    }
  });
  return mergedRoom;
}

function _createMatterMapContext(rooms = []) {
  const usedMapIds = new Set();
  const mapIdByKey = new Map();
  const maps = [];

  rooms.forEach((room) => {
    if (!room || room.mapId == null || room.mapId === '') {
      return;
    }

    const vendorMapId = String(room.mapId);
    if (mapIdByKey.has(vendorMapId)) {
      return;
    }

    const mapId = _stableMatterMapId(vendorMapId, usedMapIds);
    mapIdByKey.set(vendorMapId, mapId);
    maps.push({
      mapId,
      name: room.mapName || `Map ${vendorMapId}`
    });
  });

  return { maps, mapIdByKey };
}

function _stableMatterMapId(id, usedMapIds = new Set()) {
  let numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId < 0) {
    numericId = _hashToMatterAreaId(String(id));
  }

  while (usedMapIds.has(numericId)) {
    numericId += 1;
  }

  usedMapIds.add(numericId);
  return numericId;
}

function _dedupeRooms(rooms) {
  return Array.from(new Map(rooms.filter(room => room && room.id != null).map(room => [String(room.id), room])).values());
}

function _parseMaybeJson(payload) {
  if (typeof payload !== 'string') {
    return payload;
  }

  const trimmedPayload = payload.trim();
  if (!trimmedPayload.length) {
    return payload;
  }

  try {
    return JSON.parse(trimmedPayload);
  } catch (err) {
    // Some vendor metadata uses single quotes in example-like JSON strings.
    try {
      return JSON.parse(trimmedPayload.replace(/'/g, '"'));
    } catch (ignoredErr) {
      return payload;
    }
  }
}

function _hashToMatterAreaId(value) {
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = ((hash << 5) - hash) + value.charCodeAt(i);
    hash |= 0;
  }
  return (Math.abs(hash) % (AREA_ID_MAX - AREA_ID_MIN + 1)) + AREA_ID_MIN;
}

function _looksLikeVendorRoomId(value) {
  const strValue = String(value);
  return strValue.length > 4 || Number(strValue) > AREA_ID_MAX;
}

module.exports = {
  MATTER_RVC_RUN_MODES,
  MATTER_RVC_CLEAN_MODES,
  MATTER_RVC_OPERATIONAL_STATES,
  MATTER_RVC_ERROR_STATES,
  MATTER_RVC_RUN_MODE_TAGS,
  MATTER_RVC_CLEAN_MODE_TAGS,
  batteryPercentToMatter,
  batteryChargeLevel,
  matterOperationalStateFromFlags,
  truncateMatterString,
  normalizeMatterOperationalError,
  matterOperationalErrorFromFault,
  normalizeMatterRooms,
  matterMapsFromRooms,
  matterAreasFromRooms,
  parseRoomsFromUnknownPayload,
  parseMapIdsFromUnknownPayload
};
