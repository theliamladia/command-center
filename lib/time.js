const ZONE = process.env.CC_TIME_ZONE || 'America/New_York';

// Offset in minutes of ZONE from UTC at the given instant.
function offsetMinutes(date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: ZONE,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value])
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUtc - date.getTime()) / 60000);
}

// "Later" means 8:00 AM tomorrow in your time zone.
export function tomorrowMorning(now = new Date()) {
  const local = new Date(now.getTime() + offsetMinutes(now) * 60000);
  const target = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1, 8, 0, 0);
  const guess = new Date(target - offsetMinutes(now) * 60000);
  return new Date(target - offsetMinutes(guess) * 60000);
}
