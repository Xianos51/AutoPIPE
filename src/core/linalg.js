export function solveLinearSystem(matrix, rhs) {
  const n = rhs.length;
  const a = matrix.map((row) => Float64Array.from(row));
  const b = Float64Array.from(rhs);
  const scale = Math.max(1, ...a.map((row) => row.reduce((max, value) => Math.max(max, Math.abs(value)), 0)));

  for (let column = 0; column < n; column += 1) {
    let pivotRow = column;
    let pivotValue = Math.abs(a[column][column]);
    for (let row = column + 1; row < n; row += 1) {
      const value = Math.abs(a[row][column]);
      if (value > pivotValue) {
        pivotValue = value;
        pivotRow = row;
      }
    }
    if (pivotValue < scale * 1e-14) return null;
    if (pivotRow !== column) {
      const tmpRow = a[column];
      a[column] = a[pivotRow];
      a[pivotRow] = tmpRow;
      const tmpB = b[column];
      b[column] = b[pivotRow];
      b[pivotRow] = tmpB;
    }
    const pivot = a[column][column];
    for (let row = column + 1; row < n; row += 1) {
      const factor = a[row][column] / pivot;
      if (factor === 0) continue;
      for (let k = column; k < n; k += 1) a[row][k] -= factor * a[column][k];
      b[row] -= factor * b[column];
    }
  }

  const x = new Float64Array(n);
  for (let row = n - 1; row >= 0; row -= 1) {
    let sum = b[row];
    for (let k = row + 1; k < n; k += 1) sum -= a[row][k] * x[k];
    if (Math.abs(a[row][row]) < 1e-300) return null;
    x[row] = sum / a[row][row];
  }
  return x;
}

export function dot(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += a[i] * b[i];
  return sum;
}

export function maxAbs(values) {
  let max = 0;
  for (const value of values) {
    const abs = Math.abs(value);
    if (abs > max) max = abs;
  }
  return max;
}
