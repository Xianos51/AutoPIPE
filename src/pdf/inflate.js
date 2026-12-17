const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCE_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const DISTANCE_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

class BitReader {
  constructor(bytes, offset = 0) {
    this.bytes = bytes;
    this.position = offset;
    this.bitBuffer = 0;
    this.bitCount = 0;
  }

  bits(count) {
    while (this.bitCount < count) {
      if (this.position >= this.bytes.length) throw new Error('Flux compressé tronqué.');
      this.bitBuffer |= this.bytes[this.position] << this.bitCount;
      this.position += 1;
      this.bitCount += 8;
    }
    const value = this.bitBuffer & ((1 << count) - 1);
    this.bitBuffer >>>= count;
    this.bitCount -= count;
    return value;
  }

  align() {
    this.bitBuffer = 0;
    this.bitCount = 0;
  }
}

function buildHuffman(lengths) {
  const maxBits = Math.max(...lengths, 0);
  const counts = new Array(maxBits + 1).fill(0);
  for (const length of lengths) if (length) counts[length] += 1;
  const offsets = new Array(maxBits + 1).fill(0);
  for (let bits = 1; bits < maxBits; bits += 1) offsets[bits + 1] = offsets[bits] + counts[bits];
  const symbols = new Array(lengths.length).fill(0);
  for (let symbol = 0; symbol < lengths.length; symbol += 1) {
    const length = lengths[symbol];
    if (!length) continue;
    symbols[offsets[length]] = symbol;
    offsets[length] += 1;
  }
  return { counts, symbols, maxBits };
}

function decodeSymbol(reader, table) {
  let code = 0;
  let first = 0;
  let index = 0;
  for (let length = 1; length <= table.maxBits; length += 1) {
    code |= reader.bits(1);
    const count = table.counts[length];
    if (code - first < count) return table.symbols[index + (code - first)];
    index += count;
    first = (first + count) << 1;
    code <<= 1;
  }
  throw new Error('Code Huffman invalide.');
}

function inflateRaw(bytes, offset = 0) {
  const reader = new BitReader(bytes, offset);
  const output = [];
  let final = 0;

  while (!final) {
    final = reader.bits(1);
    const type = reader.bits(2);

    if (type === 0) {
      reader.align();
      const length = bytes[reader.position] | (bytes[reader.position + 1] << 8);
      reader.position += 4;
      for (let i = 0; i < length; i += 1) output.push(bytes[reader.position + i]);
      reader.position += length;
      continue;
    }

    let lengthTable;
    let distanceTable;
    if (type === 1) {
      const literalLengths = new Array(288);
      for (let i = 0; i < 144; i += 1) literalLengths[i] = 8;
      for (let i = 144; i < 256; i += 1) literalLengths[i] = 9;
      for (let i = 256; i < 280; i += 1) literalLengths[i] = 7;
      for (let i = 280; i < 288; i += 1) literalLengths[i] = 8;
      lengthTable = buildHuffman(literalLengths);
      distanceTable = buildHuffman(new Array(30).fill(5));
    } else if (type === 2) {
      const literalCount = reader.bits(5) + 257;
      const distanceCount = reader.bits(5) + 1;
      const codeLengthCount = reader.bits(4) + 4;
      const codeLengths = new Array(19).fill(0);
      for (let i = 0; i < codeLengthCount; i += 1) codeLengths[CODE_LENGTH_ORDER[i]] = reader.bits(3);
      const codeTable = buildHuffman(codeLengths);
      const lengths = [];
      while (lengths.length < literalCount + distanceCount) {
        const symbol = decodeSymbol(reader, codeTable);
        if (symbol < 16) {
          lengths.push(symbol);
        } else if (symbol === 16) {
          const repeat = reader.bits(2) + 3;
          const previous = lengths[lengths.length - 1] ?? 0;
          for (let i = 0; i < repeat; i += 1) lengths.push(previous);
        } else if (symbol === 17) {
          const repeat = reader.bits(3) + 3;
          for (let i = 0; i < repeat; i += 1) lengths.push(0);
        } else {
          const repeat = reader.bits(7) + 11;
          for (let i = 0; i < repeat; i += 1) lengths.push(0);
        }
      }
      lengthTable = buildHuffman(lengths.slice(0, literalCount));
      distanceTable = buildHuffman(lengths.slice(literalCount, literalCount + distanceCount));
    } else {
      throw new Error('Type de bloc DEFLATE non pris en charge.');
    }

    for (;;) {
      const symbol = decodeSymbol(reader, lengthTable);
      if (symbol < 256) {
        output.push(symbol);
        continue;
      }
      if (symbol === 256) break;
      const lengthIndex = symbol - 257;
      if (lengthIndex >= LENGTH_BASE.length) throw new Error('Symbole de longueur invalide.');
      const copyLength = LENGTH_BASE[lengthIndex] + reader.bits(LENGTH_EXTRA[lengthIndex]);
      const distanceSymbol = decodeSymbol(reader, distanceTable);
      const copyDistance = DISTANCE_BASE[distanceSymbol] + reader.bits(DISTANCE_EXTRA[distanceSymbol]);
      const start = output.length - copyDistance;
      if (start < 0) throw new Error('Distance de copie invalide.');
      for (let i = 0; i < copyLength; i += 1) output.push(output[start + i]);
    }
  }

  return Uint8Array.from(output);
}

export function inflate(bytes) {
  if (bytes.length > 2 && bytes[0] === 0x78) {
    const header = (bytes[0] << 8) | bytes[1];
    if (header % 31 === 0) return inflateRaw(bytes, 2);
  }
  return inflateRaw(bytes);
}

export function inflateWithHeader(bytes) {
  return inflate(bytes);
}

export function bytesToString(bytes) {
  let result = '';
  const chunk = 8192;
  for (let i = 0; i < bytes.length; i += chunk) {
    result += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return result;
}
