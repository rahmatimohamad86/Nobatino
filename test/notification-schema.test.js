const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('database notification constraints allow booking rejection events', () => {
  const schema = fs.readFileSync(path.join(__dirname, '../server/database/schema.sql'), 'utf8');
  assert.match(schema, /notification_outbox_event_type_check[\s\S]*booking_rejected/);
  assert.match(schema, /salon_notification_settings_event_type_check[\s\S]*booking_rejected/);
});
