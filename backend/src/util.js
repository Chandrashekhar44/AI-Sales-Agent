
const { db } = require('./db');

const IST = 19800000;

const now = () => Date.now() + (db.settings.clockOffsetMs ?? db.settings.clockOffset ?? 0);

const istHour = (ts = now()) => new Date(ts + IST).getUTCHours();

const istDate = (ts = now()) => new Date(ts + IST).toISOString().slice(0, 10);

function atIST(ts, dayOffset, hour) {
  const d = new Date(ts + IST);
  d.setUTCDate(d.getUTCDate() + dayOffset);
  d.setUTCHours(hour, 0, 0, 0);
  return d.getTime() - IST;
}

const inr = (n) => '₹' + Math.round(n).toLocaleString('en-IN');

const fmtWhen = (ts) =>
  new Date(ts + IST).toUTCString().replace(' GMT', ' IST').slice(0, 22) + ' IST';

module.exports = { now, istHour, istDate, atIST, inr, fmtWhen, IST };
