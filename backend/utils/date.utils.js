/**
 * Adds a month offset to a YYYY-MM-DD date string, clamping the day to the last day of the target month.
 */
const addMonthsToYmd = (ymd, monthOffset) => {
  if (!ymd || typeof ymd !== 'string') return null;
  const match = ymd.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;

  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);

  const totalMonths = (year * 12) + (month - 1) + Number(monthOffset || 0);
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIndex = ((totalMonths % 12) + 12) % 12; // 0..11
  const maxDayInMonth = new Date(targetYear, targetMonthIndex + 1, 0).getDate();
  const clampedDay = Math.min(day, maxDayInMonth);

  return `${targetYear}-${String(targetMonthIndex + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
};

/**
 * Normalizes a YYYY-MM-DD input date to noon in Argentina (-03:00) UTC ISO string.
 */
const normalizeFechaForDb = (fecha) => {
  if (!fecha || typeof fecha !== 'string') return fecha || null;
  const trimmed = fecha.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const dt = new Date(`${trimmed}T12:00:00-03:00`);
    return !isNaN(dt.getTime()) ? dt.toISOString() : trimmed;
  }
  return trimmed;
};

module.exports = {
  addMonthsToYmd,
  normalizeFechaForDb
};
