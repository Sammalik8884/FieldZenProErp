import React, { useMemo } from "react";

interface VersionSpec {
    version: number;
    totalDataCodewords: number;
    ecCodewordsPerBlock: number;
    group1Blocks: number;
    group1DataCodewords: number;
    group2Blocks: number;
    group2DataCodewords: number;
    alignmentCenters: number[];
}

// ISO/IEC 18004 ECC Level L specifications for Versions 1..10 (supports up to 271 UTF-8 bytes)
const VERSION_SPECS_L: VersionSpec[] = [
    { version: 1, totalDataCodewords: 19, ecCodewordsPerBlock: 7, group1Blocks: 1, group1DataCodewords: 19, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [] },
    { version: 2, totalDataCodewords: 34, ecCodewordsPerBlock: 10, group1Blocks: 1, group1DataCodewords: 34, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 18] },
    { version: 3, totalDataCodewords: 55, ecCodewordsPerBlock: 15, group1Blocks: 1, group1DataCodewords: 55, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 22] },
    { version: 4, totalDataCodewords: 80, ecCodewordsPerBlock: 20, group1Blocks: 1, group1DataCodewords: 80, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 26] },
    { version: 5, totalDataCodewords: 108, ecCodewordsPerBlock: 26, group1Blocks: 1, group1DataCodewords: 108, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 30] },
    { version: 6, totalDataCodewords: 136, ecCodewordsPerBlock: 18, group1Blocks: 2, group1DataCodewords: 68, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 34] },
    { version: 7, totalDataCodewords: 156, ecCodewordsPerBlock: 20, group1Blocks: 2, group1DataCodewords: 78, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 22, 38] },
    { version: 8, totalDataCodewords: 194, ecCodewordsPerBlock: 24, group1Blocks: 2, group1DataCodewords: 97, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 24, 42] },
    { version: 9, totalDataCodewords: 232, ecCodewordsPerBlock: 30, group1Blocks: 2, group1DataCodewords: 116, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 26, 46] },
    { version: 10, totalDataCodewords: 274, ecCodewordsPerBlock: 18, group1Blocks: 2, group1DataCodewords: 68, group2Blocks: 2, group2DataCodewords: 69, alignmentCenters: [6, 28, 50] },
];

const gfMul = (x: number, y: number): number => {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
        z = (z << 1) ^ ((z >>> 7) * 0x11d);
        z ^= ((y >>> i) & 1) * x;
    }
    return z;
};

const rsDivisor = (degree: number): Uint8Array => {
    const result = new Uint8Array(degree);
    result[degree - 1] = 1;
    let root = 1;
    for (let i = 0; i < degree; i++) {
        for (let j = 0; j < degree; j++) {
            result[j] = gfMul(result[j], root);
            if (j + 1 < degree) result[j] ^= result[j + 1];
        }
        root = gfMul(root, 0x02);
    }
    return result;
};

const rsRemainder = (data: Uint8Array, divisor: Uint8Array): Uint8Array => {
    const result = new Uint8Array(divisor.length);
    for (const b of data) {
        const factor = b ^ result[0];
        result.copyWithin(0, 1);
        result[divisor.length - 1] = 0;
        for (let i = 0; i < divisor.length; i++) {
            result[i] ^= gfMul(divisor[i], factor);
        }
    }
    return result;
};

export const encodeQrMatrix = (text: string): boolean[][] | null => {
    const bytes = new TextEncoder().encode(text);
    const spec = VERSION_SPECS_L.find((s) => {
        const countBits = s.version <= 9 ? 8 : 16;
        const availableBits = s.totalDataCodewords * 8 - 4 - countBits;
        return bytes.length * 8 <= availableBits;
    });
    if (!spec) return null;

    const { version, totalDataCodewords, ecCodewordsPerBlock } = spec;
    const countBits = version <= 9 ? 8 : 16;

    // 1. Build bit buffer (Byte mode = 0100)
    const bits: number[] = [];
    const appendBits = (val: number, len: number) => {
        for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };

    appendBits(0b0100, 4);
    appendBits(bytes.length, countBits);
    for (const b of bytes) appendBits(b, 8);

    const capacityBits = totalDataCodewords * 8;
    appendBits(0, Math.min(4, capacityBits - bits.length));
    appendBits(0, (8 - (bits.length % 8)) % 8);

    for (let padByte = 0xec; bits.length < capacityBits; padByte ^= 0xec ^ 0x11) {
        appendBits(padByte, 8);
    }

    const dataCodewords = new Uint8Array(totalDataCodewords);
    for (let i = 0; i < bits.length; i++) {
        dataCodewords[i >>> 3] |= bits[i] << (7 - (i & 7));
    }

    // 2. Split into blocks, compute Reed-Solomon ECC, and interleave
    const divisor = rsDivisor(ecCodewordsPerBlock);
    const dataBlocks: Uint8Array[] = [];
    const ecBlocks: Uint8Array[] = [];
    let offset = 0;

    for (let i = 0; i < spec.group1Blocks; i++) {
        const block = dataCodewords.slice(offset, offset + spec.group1DataCodewords);
        offset += spec.group1DataCodewords;
        dataBlocks.push(block);
        ecBlocks.push(rsRemainder(block, divisor));
    }
    for (let i = 0; i < spec.group2Blocks; i++) {
        const block = dataCodewords.slice(offset, offset + spec.group2DataCodewords);
        offset += spec.group2DataCodewords;
        dataBlocks.push(block);
        ecBlocks.push(rsRemainder(block, divisor));
    }

    const interleaved: number[] = [];
    const maxDataLen = Math.max(spec.group1DataCodewords, spec.group2DataCodewords);
    for (let i = 0; i < maxDataLen; i++) {
        for (const blk of dataBlocks) {
            if (i < blk.length) interleaved.push(blk[i]);
        }
    }
    for (let i = 0; i < ecCodewordsPerBlock; i++) {
        for (const blk of ecBlocks) {
            interleaved.push(blk[i]);
        }
    }

    // 3. Construct matrix & function patterns
    const size = version * 4 + 17;
    const modules: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
    const isFunction: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

    const setFunc = (r: number, c: number, dark: boolean) => {
        if (r >= 0 && r < size && c >= 0 && c < size) {
            modules[r][c] = dark;
            isFunction[r][c] = true;
        }
    };

    const drawFinder = (centerR: number, centerC: number) => {
        for (let dy = -4; dy <= 4; dy++) {
            for (let dx = -4; dx <= 4; dx++) {
                const dist = Math.max(Math.abs(dx), Math.abs(dy));
                setFunc(centerR + dy, centerC + dx, dist !== 2 && dist !== 4);
            }
        }
    };

    const drawAlignment = (centerR: number, centerC: number) => {
        for (let dy = -2; dy <= 2; dy++) {
            for (let dx = -2; dx <= 2; dx++) {
                setFunc(centerR + dy, centerC + dx, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
            }
        }
    };

    // Timing patterns
    for (let i = 0; i < size; i++) {
        setFunc(6, i, i % 2 === 0);
        setFunc(i, 6, i % 2 === 0);
    }

    // 3 Finder patterns
    drawFinder(3, 3);
    drawFinder(3, size - 4);
    drawFinder(size - 4, 3);

    // Alignment patterns
    const centers = spec.alignmentCenters;
    for (let i = 0; i < centers.length; i++) {
        for (let j = 0; j < centers.length; j++) {
            const isFinderCorner =
                (i === 0 && j === 0) ||
                (i === 0 && j === centers.length - 1) ||
                (i === centers.length - 1 && j === 0);
            if (!isFinderCorner) drawAlignment(centers[i], centers[j]);
        }
    }

    // Reserve format bits + dark module
    for (let i = 0; i <= 5; i++) setFunc(i, 8, false);
    setFunc(7, 8, false);
    setFunc(8, 8, false);
    setFunc(8, 7, false);
    for (let i = 9; i < 15; i++) setFunc(8, 14 - i, false);
    for (let i = 0; i < 8; i++) setFunc(8, size - 1 - i, false);
    for (let i = 8; i < 15; i++) setFunc(size - 15 + i, 8, false);
    setFunc(size - 8, 8, true); // Dark module

    // Version info for V >= 7
    if (version >= 7) {
        let rem = version;
        for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
        const vBits = (version << 12) | rem;
        for (let i = 0; i < 18; i++) {
            const bit = ((vBits >>> i) & 1) !== 0;
            const a = size - 11 + (i % 3);
            const b = Math.floor(i / 3);
            setFunc(b, a, bit);
            setFunc(a, b, bit);
        }
    }

    // 4. Zigzag data placement
    let bitIdx = 0;
    const totalBits = interleaved.length * 8;
    for (let right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        const upward = ((right + 1) & 2) === 0;
        for (let vert = 0; vert < size; vert++) {
            const r = upward ? size - 1 - vert : vert;
            for (let j = 0; j < 2; j++) {
                const c = right - j;
                if (!isFunction[r][c]) {
                    let dark = false;
                    if (bitIdx < totalBits) {
                        dark = ((interleaved[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) !== 0;
                        bitIdx++;
                    }
                    modules[r][c] = dark;
                }
            }
        }
    }

    // 5. Apply Mask 0 ((r + c) % 2 === 0) and write Format Info for Level L (01) + Mask 0 (000)
    const mask = 0;
    for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
            if (!isFunction[r][c] && (r + c) % 2 === 0) {
                modules[r][c] = !modules[r][c];
            }
        }
    }

    const formatData = (0b01 << 3) | mask;
    let fRem = formatData;
    for (let i = 0; i < 10; i++) fRem = (fRem << 1) ^ ((fRem >>> 9) * 0x537);
    const fBits = ((formatData << 10) | fRem) ^ 0x5412;
    const getFBit = (i: number) => ((fBits >>> i) & 1) !== 0;

    for (let i = 0; i <= 5; i++) modules[i][8] = getFBit(i);
    modules[7][8] = getFBit(6);
    modules[8][8] = getFBit(7);
    modules[8][7] = getFBit(8);
    for (let i = 9; i < 15; i++) modules[8][14 - i] = getFBit(i);

    for (let i = 0; i < 8; i++) modules[8][size - 1 - i] = getFBit(i);
    for (let i = 8; i < 15; i++) modules[size - 15 + i][8] = getFBit(i);
    modules[size - 8][8] = true;

    return modules;
};

export const QrCodeSvg: React.FC<{ value: string; size?: number }> = ({ value, size = 184 }) => {
    const matrix = useMemo(() => encodeQrMatrix(value), [value]);

    if (!matrix) {
        return null;
    }

    const quietZone = 3;
    const total = matrix.length + quietZone * 2;
    const pathParts: string[] = [];

    for (let r = 0; r < matrix.length; r++) {
        for (let c = 0; c < matrix.length; c++) {
            if (matrix[r][c]) {
                pathParts.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
            }
        }
    }

    return (
        <svg
            width={size}
            height={size}
            viewBox={`0 0 ${total} ${total}`}
            shapeRendering="crispEdges"
            className="rounded-lg border border-slate-200 bg-white shadow-xs"
            aria-label="Authenticator TOTP QR Code"
        >
            <rect width={total} height={total} fill="#ffffff" />
            <path d={pathParts.join("")} fill="#101828" />
        </svg>
    );
};
