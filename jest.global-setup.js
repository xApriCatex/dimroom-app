// Rule 42h: the time zone the tests run in. UK time unless the run asked for another (jest-tz.js runs the whole suite
// in far-off zones). It is set here, once in the main jest process before the test workers start, because setting TZ
// inside a test file or a setupFiles script does not move the clock there: the old line in jest.setup.js only looked
// right because this PC is in UK time, and it made zone runs quietly test London again.
module.exports = function setZone() {
  process.env.TZ = process.env.TZ || 'Europe/London';
};
