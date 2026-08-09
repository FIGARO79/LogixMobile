/**
 * Utilidad avanzada para el parseo de códigos de barras GS1-128, códigos QR
 * y códigos de barras estándar (EAN-13, Code-128, Code-39, UPC, etc.)
 */

/**
 * Tabla de Identificadores de Aplicación (AIs) GS1 comunes.
 * length: longitud fija del dato tras el AI, o null si es de longitud variable (delimitado por FNC1 \u001d).
 */
const GS1_AIS = [
    { ai: '01', key: 'gtin', length: 14, label: 'GTIN' },
    { ai: '02', key: 'contentGtin', length: 14, label: 'GTIN del Contenido' },
    { ai: '10', key: 'lot', length: null, maxLength: 20, label: 'Lote' },
    { ai: '11', key: 'prodDate', length: 6, label: 'Fecha Producción' },
    { ai: '13', key: 'packDate', length: 6, label: 'Fecha Empaque' },
    { ai: '15', key: 'bestBefore', length: 6, label: 'Consumo Preferente' },
    { ai: '17', key: 'expirationDate', length: 6, label: 'Fecha Vencimiento' },
    { ai: '21', key: 'serial', length: null, maxLength: 20, label: 'Serie' },
    { ai: '30', key: 'quantity', length: null, maxLength: 8, label: 'Cantidad' },
    { ai: '37', key: 'tradeQuantity', length: null, maxLength: 8, label: 'Cantidad Unidades' },
    { ai: '240', key: 'additionalItemCode', length: null, maxLength: 30, label: 'Código Adicional' },
    { ai: '400', key: 'customerOrder', length: null, maxLength: 30, label: 'Pedido Cliente' },
];

/**
 * Parsea una cadena de texto formateada con paréntesis GS1. Ej: (01)07701234567890(10)LOTE123
 */
const parseGS1Parentheses = (rawStr) => {
    const regex = /\((\d{2,4})\)([^()]+)/g;
    const result = { isGS1: false, additionalData: {} };
    let match;

    while ((match = regex.exec(rawStr)) !== null) {
        const ai = match[1];
        const val = match[2].trim();
        result.isGS1 = true;

        const spec = GS1_AIS.find(item => item.ai === ai);
        if (spec) {
            if (spec.key === 'gtin' || spec.key === 'additionalItemCode') {
                result.itemCode = val;
            } else if (spec.key === 'lot') {
                result.lot = val;
            } else if (spec.key === 'serial') {
                result.serial = val;
            } else if (spec.key === 'expirationDate') {
                result.expirationDate = formatGS1Date(val);
            } else if (spec.key === 'quantity' || spec.key === 'tradeQuantity') {
                result.quantity = parseFloat(val);
            }
            result.additionalData[spec.key] = val;
        } else {
            result.additionalData[`ai_${ai}`] = val;
        }
    }

    return result.isGS1 ? result : null;
};

/**
 * Parsea una cadena GS1 pura con o sin FNC1 (\u001d / \x1d). Ej: 010770123456789010LOTE123\x1d17251231
 */
const parseGS1Stream = (rawStr) => {
    // Eliminar identificadores de simbología ISO/IEC (ej. ]C1, ]e0, ]d2)
    let clean = rawStr.replace(/^\][a-zA-Z0-9]{2}/, '').trim();

    // Si empieza con 01 (GTIN)
    if (!clean.startsWith('01') || clean.length < 16) {
        return null;
    }

    const result = { isGS1: true, additionalData: {} };
    
    // Extraer GTIN (AI 01 -> 14 dígitos)
    const gtin = clean.substring(2, 16);
    if (!/^\d{14}$/.test(gtin)) {
        return null;
    }
    result.itemCode = gtin;
    result.additionalData.gtin = gtin;

    let remainder = clean.substring(16);
    
    // Separar por carácter de control FNC1 (\u001d o \x1d) si existe
    const fnc1Char = '\u001d';
    const parts = remainder.split(new RegExp(`[${fnc1Char}\\x1d]`));

    for (let part of parts) {
        if (!part) continue;
        let pos = 0;
        while (pos < part.length) {
            let matched = false;
            for (let spec of GS1_AIS) {
                if (part.startsWith(spec.ai, pos)) {
                    pos += spec.ai.length;
                    let val = '';
                    if (spec.length !== null) {
                        val = part.substring(pos, pos + spec.length);
                        pos += spec.length;
                    } else {
                        // Longitud variable hasta el final de la parte
                        val = part.substring(pos);
                        pos = part.length;
                    }

                    if (val) {
                        if (spec.key === 'lot') result.lot = val;
                        else if (spec.key === 'serial') result.serial = val;
                        else if (spec.key === 'expirationDate') result.expirationDate = formatGS1Date(val);
                        else if (spec.key === 'quantity') result.quantity = parseFloat(val);
                        result.additionalData[spec.key] = val;
                    }
                    matched = true;
                    break;
                }
            }
            if (!matched) {
                // Si no coincide ningún AI conocido, avanzar un carácter para no enciclarse
                pos++;
            }
        }
    }

    return result;
};

/**
 * Parsea un código QR estructurado (JSON, delimitado por pipes/comas/puntos y comas, o GS1 Digital Link)
 */
const parseQRPayload = (rawStr) => {
    const trimmed = rawStr.trim();

    // 1. Probar formato JSON
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
        try {
            const data = JSON.parse(trimmed);
            const itemCode = data.item_code || data.itemCode || data.sku || data.code || data.item || data.gtin || data.id;
            if (itemCode) {
                return {
                    isQR: true,
                    itemCode: String(itemCode).trim(),
                    lot: data.lot || data.lote || data.batch || undefined,
                    serial: data.serial || data.sn || data.serie || undefined,
                    quantity: data.quantity || data.qty || data.cant || undefined,
                    expirationDate: data.expirationDate || data.exp || data.vencimiento || undefined,
                    additionalData: data,
                };
            }
        } catch (e) {
            // No es un JSON válido
        }
    }

    // 2. Probar formato GS1 Digital Link URL (ej: https://id.gs1.org/01/07701234567890/10/LOT123)
    if (trimmed.includes('/01/')) {
        const match = trimmed.match(/\/01\/(\d{14}|\d{13}|\d{12})(?:\/10\/([^/?]+))?(?:\/21\/([^/?]+))?/);
        if (match) {
            return {
                isQR: true,
                isGS1: true,
                itemCode: match[1],
                lot: match[2] || undefined,
                serial: match[3] || undefined,
                additionalData: { gtin: match[1], lot: match[2], serial: match[3] }
            };
        }
    }

    // 3. Probar formato delimitado por '|' o ';' (ej: SKU123|LOTE456|10 o SKU:SKU123;LOT:LOTE456)
    if (trimmed.includes('|') || (trimmed.includes(';') && trimmed.includes(':'))) {
        const delimiter = trimmed.includes('|') ? '|' : ';';
        const parts = trimmed.split(delimiter).map(p => p.trim());

        if (parts.length >= 2) {
            const parsedObj = {};
            let extractedCode = null;

            parts.forEach((part, index) => {
                if (part.includes(':') || part.includes('=')) {
                    const [k, v] = part.split(/[:=]/);
                    const keyLower = k.trim().toLowerCase();
                    const val = v ? v.trim() : '';

                    if (['sku', 'item', 'code', 'item_code', 'gtin'].includes(keyLower)) {
                        extractedCode = val;
                    } else if (['lot', 'lote', 'batch'].includes(keyLower)) {
                        parsedObj.lot = val;
                    } else if (['qty', 'quantity', 'cant'].includes(keyLower)) {
                        parsedObj.quantity = parseFloat(val);
                    } else if (['sn', 'serial', 'serie'].includes(keyLower)) {
                        parsedObj.serial = val;
                    }
                    parsedObj[keyLower] = val;
                } else if (index === 0) {
                    // Primer elemento sin clave = Código de Ítem
                    extractedCode = part;
                } else if (index === 1 && !parsedObj.lot) {
                    // Segundo elemento sin clave = Lote
                    parsedObj.lot = part;
                } else if (index === 2 && !parsedObj.quantity && !isNaN(part)) {
                    // Tercer elemento numérico = Cantidad
                    parsedObj.quantity = parseFloat(part);
                }
            });

            if (extractedCode) {
                return {
                    isQR: true,
                    itemCode: extractedCode,
                    lot: parsedObj.lot,
                    serial: parsedObj.serial,
                    quantity: parsedObj.quantity,
                    additionalData: parsedObj,
                };
            }
        }
    }

    return null;
};

/**
 * Formatea fechas GS1 YYMMDD a YYYY-MM-DD
 */
const formatGS1Date = (yymmdd) => {
    if (!yymmdd || yymmdd.length !== 6 || !/^\d{6}$/.test(yymmdd)) return yymmdd;
    const yy = parseInt(yymmdd.substring(0, 2), 10);
    const mm = yymmdd.substring(2, 4);
    const dd = yymmdd.substring(4, 6);
    // Asumir siglo 2000+
    const yyyy = 2000 + yy;
    return `${yyyy}-${mm}-${dd}`;
};

/**
 * Limpia y normaliza un código de ítem (ej: remover ceros iniciales de GTIN-14 si representa EAN-13)
 */
export const normalizeItemCode = (code) => {
    if (!code) return '';
    let str = String(code).trim();

    // Eliminar prefijos de simbología ISO (ej: ]C1, ]e0, ]d2)
    str = str.replace(/^\][a-zA-Z0-9]{2}/, '');

    // Si es un GTIN-14 que empieza con '0', recortar a 13 dígitos para coincidir con EAN-13 en BD local
    if (/^0\d{13}$/.test(str)) {
        return str.substring(1);
    }
    return str;
};

/**
 * Función principal para escanear y procesar cualquier código de barras o QR.
 * 
 * @param {string} rawInput Texto crudo recibido del escáner (DataWedge o Cámara).
 * @returns {object} Objeto procesado con itemCode, lot, serial, quantity, etc.
 */
export const parseBarcode = (rawInput) => {
    if (!rawInput) {
        return {
            raw: '',
            itemCode: '',
            isGS1: false,
            isQR: false,
            additionalData: {},
        };
    }

    const rawStr = String(rawInput).trim();

    // 1. Probar parseo GS1 con paréntesis: (01)0770123...
    if (rawStr.includes('(01)') || (rawStr.startsWith('(') && rawStr.includes(')'))) {
        const gs1Par = parseGS1Parentheses(rawStr);
        if (gs1Par && gs1Par.itemCode) {
            return {
                raw: rawStr,
                itemCode: normalizeItemCode(gs1Par.itemCode),
                rawItemCode: gs1Par.itemCode,
                lot: gs1Par.lot,
                serial: gs1Par.serial,
                quantity: gs1Par.quantity,
                expirationDate: gs1Par.expirationDate,
                isGS1: true,
                isQR: false,
                additionalData: gs1Par.additionalData,
            };
        }
    }

    // 2. Probar parseo GS1 Stream / FNC1: 010770123456789010LOTE...
    if (rawStr.startsWith('01') || rawStr.startsWith(']C1') || rawStr.includes('\u001d')) {
        const gs1Stream = parseGS1Stream(rawStr);
        if (gs1Stream && gs1Stream.itemCode) {
            return {
                raw: rawStr,
                itemCode: normalizeItemCode(gs1Stream.itemCode),
                rawItemCode: gs1Stream.itemCode,
                lot: gs1Stream.lot,
                serial: gs1Stream.serial,
                quantity: gs1Stream.quantity,
                expirationDate: gs1Stream.expirationDate,
                isGS1: true,
                isQR: false,
                additionalData: gs1Stream.additionalData,
            };
        }
    }

    // 3. Probar parseo de Código QR estructurado (JSON, GS1 URL, Delimitado)
    const qrData = parseQRPayload(rawStr);
    if (qrData && qrData.itemCode) {
        return {
            raw: rawStr,
            itemCode: normalizeItemCode(qrData.itemCode),
            rawItemCode: qrData.itemCode,
            lot: qrData.lot,
            serial: qrData.serial,
            quantity: qrData.quantity,
            expirationDate: qrData.expirationDate,
            isGS1: !!qrData.isGS1,
            isQR: true,
            additionalData: qrData.additionalData || {},
        };
    }

    // 4. Fallback: Código de barras estándar o simple
    const cleanedCode = normalizeItemCode(rawStr);
    return {
        raw: rawStr,
        itemCode: cleanedCode,
        rawItemCode: rawStr,
        isGS1: false,
        isQR: false,
        additionalData: {},
    };
};

export default parseBarcode;
