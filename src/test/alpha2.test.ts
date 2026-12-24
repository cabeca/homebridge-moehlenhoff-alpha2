import assert from 'node:assert/strict';
import test from 'node:test';
import { Alpha2Client, buildChangesXml, parseStaticXml } from '../alpha2/client';

const SAMPLE_STATIC_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Devices>
<Device>
<ID>ezr-upstairs</ID>
<TYPE>EZRCTRL1</TYPE>
<NAME>ezr-upstairs</NAME>
<VERS_SW_STM>02.15</VERS_SW_STM>
<VERS_SW_ETH>02.14</VERS_SW_ETH>
<VERS_HW>01</VERS_HW>
<TEMPERATUREUNIT>0</TEMPERATUREUNIT>
<COOLING>0</COOLING>
<NETWORK>
<MAC>38:DE:60:01:94:55</MAC>
</NETWORK>
<RELAIS>
<FUNCTION>0</FUNCTION>
</RELAIS>
<HEATAREA nr="1">
<HEATAREA_NAME>RBG1</HEATAREA_NAME>
<HEATAREA_MODE>0</HEATAREA_MODE>
<T_ACTUAL>0.0</T_ACTUAL>
<T_TARGET>0.0</T_TARGET>
<HEATAREA_STATE>0</HEATAREA_STATE>
<T_TARGET_MIN>0.0</T_TARGET_MIN>
<T_TARGET_MAX>0.0</T_TARGET_MAX>
<T_HEAT_DAY>0.0</T_HEAT_DAY>
<T_HEAT_NIGHT>0.0</T_HEAT_NIGHT>
<T_COOL_DAY>0.0</T_COOL_DAY>
<T_COOL_NIGHT>0.0</T_COOL_NIGHT>
<T_TARGET_ADJUSTABLE>0</T_TARGET_ADJUSTABLE>
</HEATAREA>
<HEATAREA nr="3">
<HEATAREA_NAME>Rute Office</HEATAREA_NAME>
<HEATAREA_MODE>0</HEATAREA_MODE>
<T_ACTUAL>21.9</T_ACTUAL>
<T_TARGET>23.0</T_TARGET>
<HEATAREA_STATE>0</HEATAREA_STATE>
<T_TARGET_MIN>5.0</T_TARGET_MIN>
<T_TARGET_MAX>30.0</T_TARGET_MAX>
<T_HEAT_DAY>23.0</T_HEAT_DAY>
<T_HEAT_NIGHT>21.0</T_HEAT_NIGHT>
<T_COOL_DAY>20.0</T_COOL_DAY>
<T_COOL_NIGHT>20.0</T_COOL_NIGHT>
<T_TARGET_ADJUSTABLE>1</T_TARGET_ADJUSTABLE>
</HEATAREA>
<HEATAREA nr="4">
<HEATAREA_NAME>Bedroom</HEATAREA_NAME>
<HEATAREA_MODE>1</HEATAREA_MODE>
<T_ACTUAL>22.3</T_ACTUAL>
<T_TARGET>23.0</T_TARGET>
<HEATAREA_STATE>0</HEATAREA_STATE>
<T_TARGET_MIN>5.0</T_TARGET_MIN>
<T_TARGET_MAX>30.0</T_TARGET_MAX>
<T_HEAT_DAY>23.0</T_HEAT_DAY>
<T_HEAT_NIGHT>19.0</T_HEAT_NIGHT>
<T_COOL_DAY>20.0</T_COOL_DAY>
<T_COOL_NIGHT>20.0</T_COOL_NIGHT>
<T_TARGET_ADJUSTABLE>1</T_TARGET_ADJUSTABLE>
</HEATAREA>
<HEATAREA nr="5">
<HEATAREA_NAME>TV room</HEATAREA_NAME>
<HEATAREA_MODE>2</HEATAREA_MODE>
<T_ACTUAL>20.1</T_ACTUAL>
<T_TARGET>19.5</T_TARGET>
<HEATAREA_STATE>0</HEATAREA_STATE>
<T_TARGET_MIN>5.0</T_TARGET_MIN>
<T_TARGET_MAX>30.0</T_TARGET_MAX>
<T_HEAT_DAY>23.0</T_HEAT_DAY>
<T_HEAT_NIGHT>19.5</T_HEAT_NIGHT>
<T_COOL_DAY>20.0</T_COOL_DAY>
<T_COOL_NIGHT>20.0</T_COOL_NIGHT>
<T_TARGET_ADJUSTABLE>1</T_TARGET_ADJUSTABLE>
</HEATAREA>
<HEATCTRL nr="1">
<INUSE>0</INUSE>
<HEATAREA_NR>4</HEATAREA_NR>
<ACTOR>0</ACTOR>
<ACTOR_PERCENT>0</ACTOR_PERCENT>
<HEATCTRL_STATE>1</HEATCTRL_STATE>
</HEATCTRL>
<HEATCTRL nr="3">
<INUSE>1</INUSE>
<HEATAREA_NR>3</HEATAREA_NR>
<ACTOR>1</ACTOR>
<ACTOR_PERCENT>79</ACTOR_PERCENT>
<HEATCTRL_STATE>1</HEATCTRL_STATE>
</HEATCTRL>
<HEATCTRL nr="4">
<INUSE>1</INUSE>
<HEATAREA_NR>4</HEATAREA_NR>
<ACTOR>0</ACTOR>
<ACTOR_PERCENT>0</ACTOR_PERCENT>
<HEATCTRL_STATE>0</HEATCTRL_STATE>
</HEATCTRL>
<IODEVICE nr="1">
<IODEVICE_TYPE>0</IODEVICE_TYPE>
<IODEVICE_ID>1</IODEVICE_ID>
<IODEVICE_VERS_HW>1</IODEVICE_VERS_HW>
<IODEVICE_VERS_SW>02.10</IODEVICE_VERS_SW>
<HEATAREA_NR>3</HEATAREA_NR>
<SIGNALSTRENGTH>2</SIGNALSTRENGTH>
<BATTERY>1</BATTERY>
<IODEVICE_STATE>0</IODEVICE_STATE>
<IODEVICE_COMERROR>0</IODEVICE_COMERROR>
<ISON>1</ISON>
</IODEVICE>
</Device>
</Devices>`;

test('parseStaticXml parses device metadata, filters inactive RBG1, and respects INUSE on HEATCTRL', () => {
  const device = parseStaticXml(SAMPLE_STATIC_XML);
  assert.equal(device.id, 'ezr-upstairs');
  assert.equal(device.type, 'EZRCTRL1');
  assert.equal(device.mac, '38:DE:60:01:94:55');
  assert.equal(device.versSwStm, '02.15');
  assert.equal(device.versHw, '01');
  assert.equal(device.cooling, false);
  assert.equal(device.coolingCapable, false);

  const rbg1 = device.heatAreas.get(1);
  assert.ok(rbg1);
  assert.equal(rbg1.name, 'RBG1');
  assert.equal(rbg1.isActive, false);

  const office = device.heatAreas.get(3);
  assert.ok(office);
  assert.equal(office.name, 'Rute Office');
  assert.equal(office.isActive, true);
  assert.equal(office.tActual, 21.9);
  assert.equal(office.tTarget, 23.0);
  assert.equal(office.heatCtrlState, true);
  assert.equal(office.valveOpeningPercent, 79);

  // HEATCTRL nr=1 has INUSE=0 and HEATCTRL_STATE=1 for area 4; must NOT mark Bedroom as heating!
  const bedroom = device.heatAreas.get(4);
  assert.ok(bedroom);
  assert.equal(bedroom.isActive, true);
  assert.equal(bedroom.heatCtrlState, false);

  assert.equal(device.ioDevices.length, 1);
  assert.equal(device.ioDevices[0].battery, 1);
  assert.equal(device.ioDevices[0].isOn, true);
});

test('buildChangesXml formats and escapes XML properly', () => {
  const xml = buildChangesXml(
    'ezr-downstairs',
    '<HEATAREA nr="1"><T_TARGET>22.5</T_TARGET></HEATAREA>',
  );
  assert.equal(
    xml,
    '<?xml version="1.0" encoding="UTF-8"?>\n<Devices><Device><ID>ezr-downstairs</ID><HEATAREA nr="1"><T_TARGET>22.5</T_TARGET></HEATAREA></Device></Devices>',
  );
});

test('Alpha2Client serializes requests, retries transient errors, and syncs Auto/Day/Night setpoints', async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  let staticCalls = 0;
  const postedBodies: string[] = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);

    await new Promise((resolve) => setTimeout(resolve, 15));

    try {
      if (method === 'GET' && url.endsWith('/data/static.xml')) {
        staticCalls++;
        if (staticCalls === 1) {
          return new Response('Busy', { status: 503, statusText: 'Service Unavailable' });
        }
        return new Response(SAMPLE_STATIC_XML, { status: 200 });
      }

      if (method === 'POST' && url.endsWith('/data/changes.xml')) {
        postedBodies.push(String(init?.body ?? ''));
        return new Response('<OK/>', { status: 200 });
      }

      return new Response('Not Found', { status: 404 });
    } finally {
      inFlight--;
    }
  };

  const client = new Alpha2Client({
    host: '10.0.1.7',
    timeoutMs: 2000,
    retryDelayMs: 5,
    fetchImpl: mockFetch,
  });

  // Fire 4 concurrent requests; serializer must keep maxInFlight === 1
  await Promise.all([
    client.updateData(),
    client.setTargetTemperature(3, 22.4),
    client.setTargetTemperature(4, 21.6),
    client.setTargetTemperature(5, 18.5),
  ]);

  assert.equal(maxInFlight, 1, 'Expected strictly serialized HTTP requests');
  assert.equal(staticCalls, 2, 'Expected 1 failed attempt + 1 successful retry');
  assert.equal(postedBodies.length, 3);

  // Area 3 is in Auto mode (0): only T_TARGET
  assert.match(postedBodies[0], /<HEATAREA nr="3"><T_TARGET>22\.4<\/T_TARGET><\/HEATAREA>/);
  // Area 4 is in Day mode (1): both T_TARGET and T_HEAT_DAY
  assert.match(
    postedBodies[1],
    /<HEATAREA nr="4"><T_TARGET>21\.6<\/T_TARGET><T_HEAT_DAY>21\.6<\/T_HEAT_DAY><\/HEATAREA>/,
  );
  // Area 5 is in Night mode (2): both T_TARGET and T_HEAT_NIGHT
  assert.match(
    postedBodies[2],
    /<HEATAREA nr="5"><T_TARGET>18\.5<\/T_TARGET><T_HEAT_NIGHT>18\.5<\/T_HEAT_NIGHT><\/HEATAREA>/,
  );

  assert.equal(client.getState()?.heatAreas.get(4)?.tTarget, 21.6);
  assert.equal(client.getState()?.heatAreas.get(4)?.tHeatDay, 21.6);
  assert.equal(client.getState()?.heatAreas.get(5)?.tHeatNight, 18.5);
});
