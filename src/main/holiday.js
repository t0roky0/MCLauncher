'use strict';
// One calendar rule for the header and the local seasonal gift.
function newYear(date = new Date()) {
  const month = date.getMonth(), day = date.getDate(), year = date.getFullYear();
  const active = (month === 11 && day >= 20) || (month === 0 && day <= 10);
  const season = month === 11 ? year + 1 : year;
  return { active, season, ends: new Date(season, 0, 11).getTime() };
}
module.exports = { newYear };
