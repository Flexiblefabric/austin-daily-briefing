/**
 * Austin Daily Briefing — Resend transport
 *
 * Store RESEND_API_KEY in Apps Script Settings > Script properties.
 * Never place the key in Sheets or source code.
 */
const ADB_RESEND = Object.freeze({
  BUILD: 'resend-transport-admin-status-v1',
  ENDPOINT: 'https://api.resend.com/emails',
  FROM: 'Austin Daily Briefing <briefing@austindailybriefing.com>',
  REPLY_TO: 'briefing@austindailybriefing.com',
  API_KEY_PROPERTY: 'RESEND_API_KEY',
  TEST_RECIPIENT_PROPERTY: 'ADB_RESEND_TEST_RECIPIENT',
  WELCOME_MODE_PROPERTY: 'ADB_RESEND_WELCOME_MODE',
  WELCOME_ALLOWLIST_PROPERTY: 'ADB_RESEND_WELCOME_ALLOWLIST',
  DAILY_MODE_PROPERTY: 'ADB_RESEND_DAILY_MODE',
  DAILY_ALLOWLIST_PROPERTY: 'ADB_RESEND_DAILY_ALLOWLIST',
  DAILY_TEMPLATE_ID: 'DAILY_BRIEFING_V1',
  DAILY_MAX_BODY_CHARS: 45000,
  SUPPORTED_INTAKE_MODES: Object.freeze(['GOOGLE ONLY', 'GOOGLE + NATIVE CONTROLLED', 'GOOGLE + NATIVE']),
  PRODUCTION_DATABASE_ID: '1pqVjQFqWoRb24jn86lOq6LoYjzBccf4WpE1kOI8_Jk0',
  PRODUCTION_INTAKE_ID: '1zL3og3MOXgm5LdUF2VfIN4Sh9oFss6NVzAGRa-Zlmho',
  CUSTOMIZE_URL: 'https://austindailybriefing.com/customize.html',
  MANAGE_URL: 'https://docs.google.com/forms/d/e/1FAIpQLSeR4whAT-kkkdx81VMGdHtVJMSVAe5CdZx-PvFhwhrwMSEFxg/viewform',
  FEEDBACK_URL: 'https://docs.google.com/forms/d/e/1FAIpQLSc_0-djww4qboFaEn9k-nEponrCBBqz-MCB81sOUtLjVsOZ7w/viewform',
  SITE_URL: 'https://austindailybriefing.com/',
  TERMS_URL: 'https://austindailybriefing.com/terms.html',
  PRIVACY_URL: 'https://austindailybriefing.com/privacy.html',
  MASTHEAD_URL: 'https://raw.githubusercontent.com/Flexiblefabric/austin-daily-briefing/main/assets/brand/adb-masthead@2x.png',
  FOOTER_MARK_URL: 'https://raw.githubusercontent.com/Flexiblefabric/austin-daily-briefing/main/assets/brand/adb-mark-reversed@2x.png',
  SENDER_CHANGE_APPROVAL_PROPERTY: 'ADB_SENDER_CHANGE_APPROVAL'
});

/**
 * Production Admin Status is independent of delivery Status.
 * An old "Admin Hold" delivery status is NEVER eligible. Unrecognized,
 * blank, or missing Admin Status also fails closed.
 */
function adbResendRequireAdminStatusHeader_(headers) {
  if (!headers || headers.indexOf('Admin Status') < 0) {
    throw new Error('Production Subscribers schema lacks Admin Status.');
  }
}
function adbResendIndexProfiles_(database) {
  const sheet = database.getSheetByName('Profiles');
  if (!sheet) throw new Error('Production Profiles sheet missing.');
  const table = adbRowsByHeader_(sheet);
  ['Profile ID','Status','Primary Preference Email'].forEach(function(header) {
    if (table.headers.indexOf(header) < 0) {
      throw new Error('Production Profiles missing header: ' + header);
    }
  });
  const byId = {};
  table.rows.forEach(function(row) {
    const id = String(row['Profile ID'] || '').trim();
    if (!id) return;
    (byId[id] = byId[id] || []).push(row);
  });
  return byId;
}
function adbResendSubscriberEligible_(row, profilesById) {
  if (String(row.Status || '').trim() !== 'Active' ||
      String(row['Admin Status'] || '').trim() !== 'OK') return false;
  const id = String(row['Profile ID'] || '').trim();
  const email = String(row.Email || '').trim().toLowerCase();
  const matches = profilesById[id] || [];
  return !!id && !!email && matches.length === 1 &&
    String(matches[0].Status || '').trim() === 'Active' &&
    String(matches[0]['Primary Preference Email'] || '').trim().toLowerCase() === email;
}

/**
 * Sends one message through Resend and returns its provider message ID.
 *
 * @param {{to: string|string[], subject: string, text: string, html?: string,
 *   idempotencyKey?: string, tags?: Object<string,string>}} message
 * @return {{id: string, statusCode: number}}
 */
function getAdbResendRuntimeStatusV1() {
  const props = PropertiesService.getScriptProperties();
  const database = SpreadsheetApp.openById(ADB_RESEND.PRODUCTION_DATABASE_ID);
  const intake = SpreadsheetApp.openById(ADB_RESEND.PRODUCTION_INTAKE_ID);
  const state = adbValidateResendDeliveryGates_(database, intake);

  const report = {
    build: ADB_RESEND.BUILD,
    databaseTarget: ADB_RESEND.PRODUCTION_DATABASE_ID,
    intakeTarget: ADB_RESEND.PRODUCTION_INTAKE_ID,
    supportedIntakeModes: ADB_RESEND.SUPPORTED_INTAKE_MODES.slice(),
    currentIntakeMode: String(state.env['Intake Mode'] || '').trim(),
    currentProcessorMode: String(state.cfg['Processor Mode'] || '').trim(),
    welcomeDeliveryMode: String(state.cfg['Welcome Delivery Mode'] || '').trim(),
    scriptWelcomeMode: String(props.getProperty(ADB_RESEND.WELCOME_MODE_PROPERTY) || 'CONTROLLED').trim().toUpperCase(),
    scriptDailyMode: String(props.getProperty(ADB_RESEND.DAILY_MODE_PROPERTY) || 'CONTROLLED').trim().toUpperCase(),
    welcomeCopy: 'state-neutral-v1',
    customizeUrl: ADB_RESEND.CUSTOMIZE_URL
  };
  Logger.log(JSON.stringify(report));
  return report;
}

function validateForm7GateDTransportCompatibilityV1() {
  const database = SpreadsheetApp.openById(ADB_RESEND.PRODUCTION_DATABASE_ID);
  const intake = SpreadsheetApp.openById(ADB_RESEND.PRODUCTION_INTAKE_ID);
  const state = adbValidateResendDeliveryGates_(database, intake);

  const nativeSignupMode = String(
    state.cfg['Native Signup Mode'] || 'DISABLED'
  ).trim().toUpperCase();
  if (['DISABLED','CONTROLLED','LIVE'].indexOf(nativeSignupMode) < 0) {
    throw new Error('Unsupported Native Signup Mode for Gate D compatibility.');
  }

  const plain = adbWelcomePlainText_();
  const html = adbWelcomeHtml_();
  const requiredCopy = 'Personalized sections use the interests and reading settings saved to your profile.';
  const newSubscriberCopy = 'If you’re new, your interests start at Normal with standard reading settings.';
  const obsoleteCopy = 'subscribers begin with all interest categories set to Normal';
  const expectedCustomizeUrl = 'https://austindailybriefing.com/customize.html';

  if (ADB_RESEND.CUSTOMIZE_URL !== expectedCustomizeUrl || /docs\.google\.com\/forms/i.test(ADB_RESEND.CUSTOMIZE_URL)) {
    throw new Error('Reader-facing Customize URL must use the native customization page.');
  }

  if (plain.indexOf(requiredCopy) < 0 || html.indexOf(requiredCopy) < 0) {
    throw new Error('Gate D Welcome copy is not return-safe in both renderers.');
  }
  if (plain.indexOf(newSubscriberCopy) < 0 || html.indexOf(newSubscriberCopy) < 0) {
    throw new Error('Gate D Welcome copy is missing the new-subscriber qualifier.');
  }
  if (plain.indexOf(obsoleteCopy) >= 0 || html.indexOf(obsoleteCopy) >= 0) {
    throw new Error('Gate D Welcome copy still contains the obsolete all-subscribers-start-Normal claim.');
  }

  const report = {
    transport: 'Resend',
    intakeMode: state.env['Intake Mode'],
    processorMode: state.cfg['Processor Mode'],
    nativeSignupMode: nativeSignupMode,
    welcomeCopy: 'RETURN_SAFE',
    customizeUrl: ADB_RESEND.CUSTOMIZE_URL,
    deliveryInvoked: false,
    writes: false
  };
  Logger.log(JSON.stringify(report));
  return report;
}

function adbResendPayload_(message) {
  const recipients = Array.isArray(message.to) ? message.to : [message.to];
  if (!recipients.length || recipients.some(function(value) { return !String(value).trim(); })) {
    throw new Error('At least one valid recipient is required.');
  }
  if (!String(message.subject || '').trim()) throw new Error('A subject is required.');
  if (!String(message.text || '').trim()) throw new Error('A plain-text body is required.');

  const payload = {
    from: ADB_RESEND.FROM,
    to: recipients.map(function(value) { return String(value).trim(); }),
    reply_to: ADB_RESEND.REPLY_TO,
    subject: String(message.subject),
    text: String(message.text)
  };
  if (message.html) payload.html = String(message.html);
  if (message.tags) {
    payload.tags = Object.keys(message.tags).map(function(name) {
      return {name: String(name), value: String(message.tags[name])};
    });
  }
  return payload;
}

function adbSendEmailViaResend_(message) {
  const apiKey = PropertiesService.getScriptProperties()
    .getProperty(ADB_RESEND.API_KEY_PROPERTY);
  if (!apiKey) throw new Error('Missing Apps Script property RESEND_API_KEY.');

  const payload = adbResendPayload_(message);

  const headers = {
    Authorization: 'Bearer ' + apiKey,
    'Content-Type': 'application/json'
  };
  if (message.idempotencyKey) {
    headers['Idempotency-Key'] = String(message.idempotencyKey).slice(0, 256);
  }

  const response = UrlFetchApp.fetch(ADB_RESEND.ENDPOINT, {
    method: 'post',
    contentType: 'application/json',
    headers: headers,
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  const statusCode = response.getResponseCode();
  const body = response.getContentText();
  let parsed = {};
  try { parsed = JSON.parse(body); } catch (ignored) {}

  if (statusCode < 200 || statusCode >= 300 || !parsed.id) {
    const detail = parsed.message || parsed.name || body || 'Unknown Resend error';
    const error = new Error('Resend rejected the message (' + statusCode + '): ' + detail);
    error.resendStatus = statusCode;
    throw error;
  }
  return {id: String(parsed.id), statusCode: statusCode};
}

/**
 * Controlled manual test. Set ADB_RESEND_TEST_RECIPIENT in Script properties first.
 */
function testAdbResendTransportV1() {
  const recipient = PropertiesService.getScriptProperties()
    .getProperty(ADB_RESEND.TEST_RECIPIENT_PROPERTY);
  if (!recipient) {
    throw new Error('Missing Apps Script property ADB_RESEND_TEST_RECIPIENT.');
  }
  const testId = Utilities.getUuid();
  const result = adbSendEmailViaResend_({
    to: recipient,
    subject: 'Austin Daily Briefing — Apps Script delivery test',
    text: 'This controlled message confirms that the production Google Apps Script can deliver through Resend. Test ID: ' + testId,
    html: '<div style="font-family:Arial,sans-serif;max-width:600px;line-height:1.5"><h1 style="font-size:24px">Austin Daily Briefing</h1><p>This controlled message confirms that the production Google Apps Script can deliver through Resend.</p><p><strong>Test ID:</strong> ' + testId + '</p></div>',
    idempotencyKey: 'adb-apps-script-test-' + testId,
    tags: {message_type: 'transport_test', environment: 'production'}
  });
  Logger.log('Resend accepted Apps Script test. Provider ID: ' + result.id);
  return result;
}

/**
 * Dispatches eligible WELCOME_V1 queue rows through Resend.
 *
 * Staging defaults to CONTROLLED. LIVE must be deliberately set in Script
 * properties after controlled queue-path QA. No time trigger is created here.
 */
function dispatchQueuedWelcomeMessagesViaResendV1() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const mode = String(props.getProperty(ADB_RESEND.WELCOME_MODE_PROPERTY) || 'CONTROLLED').toUpperCase();
    if (['CONTROLLED', 'LIVE'].indexOf(mode) < 0) throw new Error('Unsupported ADB_RESEND_WELCOME_MODE: ' + mode);
    const allowlist = new Set(String(props.getProperty(ADB_RESEND.WELCOME_ALLOWLIST_PROPERTY) || '')
      .split(',').map(function(value) { return value.trim().toLowerCase(); }).filter(Boolean));
    if (mode === 'CONTROLLED' && !allowlist.size) {
      throw new Error('CONTROLLED mode requires ADB_RESEND_WELCOME_ALLOWLIST.');
    }

    const database = SpreadsheetApp.openById(ADB_RESEND.PRODUCTION_DATABASE_ID);
    const intake = SpreadsheetApp.openById(ADB_RESEND.PRODUCTION_INTAKE_ID);
    adbValidateWelcomeDeliveryGates_(database, intake);

    const subscribers = adbRowsByHeader_(database.getSheetByName('Subscribers'));
    adbResendRequireAdminStatusHeader_(subscribers.headers);
    const profilesById = adbResendIndexProfiles_(database);
    const subscriberIndex = {};
    subscribers.rows.forEach(function(row) {
      const email = String(row.Email || '').trim().toLowerCase();
      if (!email) return;
      if (subscriberIndex[email]) subscriberIndex[email].ambiguous = true;
      else subscriberIndex[email] = {row: row, ambiguous: false};
    });

    const templates = adbRowsByHeader_(database.getSheetByName('Message Templates'));
    const welcomeTemplates = templates.rows.filter(function(row) {
      return row['Template ID'] === 'WELCOME_V1' && String(row.Active).toUpperCase() === 'TRUE' && row.Environment === 'PRODUCTION';
    });
    if (welcomeTemplates.length !== 1) throw new Error('Expected exactly one active production WELCOME_V1 template.');

    const queueSheet = database.getSheetByName('Outbound Messages');
    const queue = adbRowsByHeader_(queueSheet);
    const required = ['Message ID','Profile ID','Email','Template ID','Status','Subject','Customize URL','Sent At / Gmail ID','Notes'];
    required.forEach(function(header) {
      if (queue.headers.indexOf(header) < 0) throw new Error('Outbound Messages is missing header: ' + header);
    });
    const sentColumn = queue.headers.indexOf('Sent At / Gmail ID') + 1;
    const statusColumn = queue.headers.indexOf('Status') + 1;
    const notesColumn = queue.headers.indexOf('Notes') + 1;
    let sent = 0;
    let skipped = 0;

    queue.rows.forEach(function(row, index) {
      if (row.Status !== 'Queued' || row['Template ID'] !== 'WELCOME_V1') return;
      const sheetRow = index + 2;
      const messageId = String(row['Message ID'] || '').trim();
      const email = String(row.Email || '').trim().toLowerCase();
      if (!messageId || !email) throw new Error('Invalid queued welcome at row ' + sheetRow + '.');
      if (String(row['Sent At / Gmail ID'] || '').trim()) {
        throw new Error('Queued row already has a provider ID at row ' + sheetRow + '.');
      }
      if (mode === 'CONTROLLED' && !allowlist.has(email)) { skipped++; return; }
      const match = subscriberIndex[email];
      if (!match || match.ambiguous || !adbResendSubscriberEligible_(match.row, profilesById) ||
          match.row['Profile ID'] !== row['Profile ID']) {
        skipped++;
        return;
      }

      const subject = String(row.Subject || welcomeTemplates[0].Subject || 'Welcome to the Austin Daily Briefing');
      const text = adbWelcomePlainText_();
      const html = adbWelcomeHtml_();
      try {
        const result = adbSendEmailViaResend_({
          to: email,
          subject: subject,
          text: text,
          html: html,
          idempotencyKey: messageId,
          tags: {message_type: 'welcome', environment: 'production'}
        });
        const now = new Date();
        queueSheet.getRange(sheetRow, statusColumn).setValue('Sent');
        queueSheet.getRange(sheetRow, sentColumn).setValue(now.toISOString() + ' | Resend ID ' + result.id);
        queueSheet.getRange(sheetRow, notesColumn).setValue('Resend accepted; eligibility rechecked immediately before delivery.');
        sent++;
      } catch (error) {
        queueSheet.getRange(sheetRow, statusColumn).setValue('Failed');
        queueSheet.getRange(sheetRow, notesColumn).setValue('Resend failure: ' + String(error.message || error).slice(0, 500));
        throw error;
      }
    });
    const report = {mode: mode, sent: sent, skipped: skipped, transport: 'Resend'};
    Logger.log(JSON.stringify(report));
    return report;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Promotes only the welcome-message transport after controlled queue QA.
 * Creates one hourly Apps Script trigger; it does not alter subscriber intake.
 */
function promoteAdbResendWelcomeV1() {
  const props = PropertiesService.getScriptProperties();
  const currentMode = String(props.getProperty(ADB_RESEND.WELCOME_MODE_PROPERTY) || 'CONTROLLED').toUpperCase();
  if (currentMode !== 'CONTROLLED') throw new Error('Promotion requires CONTROLLED mode. Current mode: ' + currentMode);

  const database = SpreadsheetApp.openById(ADB_RESEND.PRODUCTION_DATABASE_ID);
  const queue = adbRowsByHeader_(database.getSheetByName('Outbound Messages'));
  const qa = queue.rows.filter(function(row) {
    return row['Message ID'] === 'WELCOME-RESEND-QA:P001:20260913T1001CT';
  });
  if (qa.length !== 1 || qa[0].Status !== 'Sent' || !/Resend ID [0-9a-f-]{36}/i.test(String(qa[0]['Sent At / Gmail ID'] || ''))) {
    throw new Error('Controlled Resend welcome QA evidence is missing or invalid.');
  }

  adbRemoveWelcomeTriggers_();
  props.setProperty(ADB_RESEND.WELCOME_MODE_PROPERTY, 'LIVE');
  ScriptApp.newTrigger('dispatchQueuedWelcomeMessagesViaResendV1')
    .timeBased()
    .everyHours(1)
    .create();

  const report = {mode: 'LIVE', trigger: 'HOURLY', transport: 'Resend', rollback: 'pauseAdbResendWelcomeV1'};
  Logger.log(JSON.stringify(report));
  return report;
}

/** Stops scheduled welcome delivery and returns the dispatcher to CONTROLLED. */
function pauseAdbResendWelcomeV1() {
  adbRemoveWelcomeTriggers_();
  PropertiesService.getScriptProperties().setProperty(ADB_RESEND.WELCOME_MODE_PROPERTY, 'CONTROLLED');
  const report = {mode: 'CONTROLLED', trigger: 'NONE', transport: 'Resend'};
  Logger.log(JSON.stringify(report));
  return report;
}

/**
 * Sends the one-time sender/domain announcement after the website cutover.
 *
 * Manual only: no trigger is created. Before running, activate the single
 * production SENDER_CHANGE_V1 template and set ADB_SENDER_CHANGE_APPROVAL to
 * APPROVED. The function resolves Active subscribers at run time, creates one
 * deterministic queue row per profile, and changes approval to COMPLETE only
 * when no announcement row remains Queued or Failed.
 */
function sendAdbSenderChangeAnnouncementV1() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const approval = props.getProperty(ADB_RESEND.SENDER_CHANGE_APPROVAL_PROPERTY);
    if (approval !== 'APPROVED' && approval !== 'COMPLETE') {
      throw new Error('Sender-change announcement requires ADB_SENDER_CHANGE_APPROVAL=APPROVED.');
    }

    const database = SpreadsheetApp.openById(ADB_RESEND.PRODUCTION_DATABASE_ID);
    const intake = SpreadsheetApp.openById(ADB_RESEND.PRODUCTION_INTAKE_ID);
    adbValidateWelcomeDeliveryGates_(database, intake);

    const siteResponse = UrlFetchApp.fetch(ADB_RESEND.SITE_URL, {
      followRedirects: true,
      muteHttpExceptions: true
    });
    if (siteResponse.getResponseCode() < 200 || siteResponse.getResponseCode() >= 300 ||
        siteResponse.getContentText().indexOf('briefing@austindailybriefing.com') < 0) {
      throw new Error('Custom-domain website is not ready for the announcement.');
    }

    const templates = adbRowsByHeader_(database.getSheetByName('Message Templates'));
    const matches = templates.rows.filter(function(row) {
      return row['Template ID'] === 'SENDER_CHANGE_V1' &&
        String(row.Active).toUpperCase() === 'TRUE' &&
        row.Environment === 'PRODUCTION';
    });
    if (matches.length !== 1) {
      throw new Error('Expected exactly one active production SENDER_CHANGE_V1 template.');
    }

    const subscribers = adbRowsByHeader_(database.getSheetByName('Subscribers'));
    adbResendRequireAdminStatusHeader_(subscribers.headers);
    const profilesById = adbResendIndexProfiles_(database);
    const active = subscribers.rows.filter(function(row) {
      return adbResendSubscriberEligible_(row, profilesById);
    });
    if (!active.length) throw new Error('No Active subscribers found.');

    const seenEmails = {};
    active.forEach(function(row) {
      const email = String(row.Email || '').trim().toLowerCase();
      const profileId = String(row['Profile ID'] || '').trim();
      if (!email || !profileId) throw new Error('Active subscriber is missing email or Profile ID.');
      if (seenEmails[email]) throw new Error('Duplicate Active subscriber email: ' + email);
      seenEmails[email] = true;
    });

    const queueSheet = database.getSheetByName('Outbound Messages');
    let queue = adbRowsByHeader_(queueSheet);
    const required = ['Message ID','Created At','Profile ID','Email','Template ID','Status','Subject','Customize URL','Sent At / Gmail ID','Notes'];
    required.forEach(function(header) {
      if (queue.headers.indexOf(header) < 0) throw new Error('Outbound Messages is missing header: ' + header);
    });
    const existingIds = new Set(queue.rows.map(function(row) { return String(row['Message ID'] || ''); }));
    const queuedAt = Utilities.formatDate(new Date(), 'America/Chicago', 'yyyy-MM-dd HH:mm:ss z');
    let created = 0;

    if (approval === 'APPROVED') active.forEach(function(row) {
      const profileId = String(row['Profile ID']).trim();
      const messageId = 'SENDER-CHANGE-V1:' + profileId;
      if (existingIds.has(messageId)) return;
      const output = queue.headers.map(function() { return ''; });
      output[queue.headers.indexOf('Message ID')] = messageId;
      output[queue.headers.indexOf('Created At')] = queuedAt;
      output[queue.headers.indexOf('Profile ID')] = profileId;
      output[queue.headers.indexOf('Email')] = String(row.Email).trim();
      output[queue.headers.indexOf('Template ID')] = 'SENDER_CHANGE_V1';
      output[queue.headers.indexOf('Status')] = 'Queued';
      output[queue.headers.indexOf('Subject')] = String(matches[0].Subject);
      output[queue.headers.indexOf('Customize URL')] = ADB_RESEND.CUSTOMIZE_URL;
      output[queue.headers.indexOf('Notes')] = 'Approval-gated custom-domain launch announcement.';
      queueSheet.appendRow(output);
      existingIds.add(messageId);
      created++;
    });

    queue = adbRowsByHeader_(queueSheet);
    const sentColumn = queue.headers.indexOf('Sent At / Gmail ID') + 1;
    const statusColumn = queue.headers.indexOf('Status') + 1;
    const notesColumn = queue.headers.indexOf('Notes') + 1;
    const activeByEmail = {};
    active.forEach(function(row) { activeByEmail[String(row.Email).trim().toLowerCase()] = row; });
    let sent = 0;
    let skipped = 0;

    queue.rows.forEach(function(row, index) {
      if (row.Status !== 'Queued' || row['Template ID'] !== 'SENDER_CHANGE_V1') return;
      const sheetRow = index + 2;
      const email = String(row.Email || '').trim().toLowerCase();
      const match = activeByEmail[email];
      if (!match || String(match['Profile ID']) !== String(row['Profile ID'])) {
        skipped++;
        return;
      }
      const result = adbSendEmailViaResend_({
        to: email,
        subject: String(row.Subject || matches[0].Subject),
        text: adbSenderChangePlainText_(),
        html: adbSenderChangeHtml_(),
        idempotencyKey: String(row['Message ID']),
        tags: {message_type: 'sender_change', environment: 'production'}
      });
      queueSheet.getRange(sheetRow, statusColumn).setValue('Sent');
      queueSheet.getRange(sheetRow, sentColumn).setValue(new Date().toISOString() + ' | Resend ID ' + result.id);
      queueSheet.getRange(sheetRow, notesColumn).setValue('Resend accepted; Active eligibility rechecked immediately before delivery.');
      sent++;
    });

    const finalQueue = adbRowsByHeader_(queueSheet).rows.filter(function(row) {
      return row['Template ID'] === 'SENDER_CHANGE_V1' &&
        (row.Status === 'Queued' || row.Status === 'Failed');
    });
    if (!finalQueue.length) props.setProperty(ADB_RESEND.SENDER_CHANGE_APPROVAL_PROPERTY, 'COMPLETE');

    const report = {created: created, sent: sent, skipped: skipped, remaining: finalQueue.length, transport: 'Resend'};
    Logger.log(JSON.stringify(report));
    return report;
  } finally {
    lock.releaseLock();
  }
}

function adbSenderChangePlainText_() {
  return 'Austin Daily Briefing has a new home.\n\n' +
    'Our official website is now ' + ADB_RESEND.SITE_URL + '\n\n' +
    'Future Austin Daily Briefing messages will come from briefing@austindailybriefing.com, and you can reply directly to that address. No action is required; your subscription and preferences are unchanged.\n\n' +
    'Customize my briefing: ' + ADB_RESEND.CUSTOMIZE_URL + '\n\n' +
    'Manage subscription: ' + ADB_RESEND.MANAGE_URL;
}

function adbSenderChangeHtml_() {
  return '<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;line-height:1.55;color:#202124">' +
    '<p style="font-size:12px;font-weight:700;letter-spacing:.08em;color:#ce1829">AUSTIN DAILY BRIEFING</p>' +
    '<h1 style="font-size:28px;margin:0 0 16px">We have a new home.</h1>' +
    '<p>Our official website is now <a href="' + ADB_RESEND.SITE_URL + '">austindailybriefing.com</a>.</p>' +
    '<p>Future Austin Daily Briefing messages will come from <strong>briefing@austindailybriefing.com</strong>, and you can reply directly to that address.</p>' +
    '<p><strong>No action is required.</strong> Your subscription and preferences are unchanged.</p>' +
    '<p><a href="' + ADB_RESEND.SITE_URL + '" style="display:inline-block;padding:12px 16px;background:#ce1829;color:#fff;text-decoration:none">Visit Austin Daily Briefing</a></p>' +
    '<p style="font-size:14px"><a href="' + ADB_RESEND.CUSTOMIZE_URL + '">Customize my briefing</a> · <a href="' + ADB_RESEND.MANAGE_URL + '">Manage subscription</a></p>' +
    '<p style="font-size:13px;color:#5f6368">You can reply directly to this email.</p></div>';
}

function adbRemoveWelcomeTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    if (trigger.getHandlerFunction() === 'dispatchQueuedWelcomeMessagesViaResendV1') {
      ScriptApp.deleteTrigger(trigger);
    }
  });
}

/**
 * Dispatches complete, validated DAILY_BRIEFING_V1 queue rows through Resend.
 *
 * The morning editorial automation owns content generation. This function owns
 * the final eligibility check, provider handoff, queue status, and matching
 * Briefing History delivery status. It defaults to CONTROLLED and creates no
 * trigger until promoteAdbResendDailyV1 is run after controlled QA.
 */
// Resend retains idempotency keys for 24 hours. Allow a one-hour margin
// between our last permitted replay and the provider retention limit.
const ADB_DAILY_ATTEMPT_PREFIX = 'ADB_RESEND_DAILY_ATTEMPT_V1_';
const ADB_DAILY_REPLAY_MS = 23 * 60 * 60 * 1000;

function adbDailyAttemptDigest_(value) {
  return Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8));
}

function adbDailyDeliveryMessage_(row) {
  return {
    to: String(row.Email || '').trim().toLowerCase(),
    subject: String(row.Subject || '').trim(),
    text: String(row['Plain Text'] || ''),
    html: String(row.HTML || ''),
    idempotencyKey: String(row['Message ID'] || '').trim(),
    tags: {
      message_type: 'daily_briefing',
      environment: 'production',
      profile_id: String(row['Profile ID'] || '').trim()
    }
  };
}

function adbDailyAttemptFingerprint_(row) {
  const message = adbDailyDeliveryMessage_(row);
  return adbDailyAttemptDigest_(JSON.stringify([
    ADB_RESEND.ENDPOINT, message.idempotencyKey, adbResendPayload_(message),
    String(row['Run ID'] || '').trim()
  ]));
}

function adbDailyRecordReceipt_(entry, matches, receipt, queueSheet, queueColumns, historySheet, historyColumns) {
  const acceptedAt = receipt.acceptedAt;
  const providerId = receipt.providerId;
  const queueEvidence = acceptedAt + ' | Resend ID ' + providerId;
  const oldQueueEvidence = String(entry.values['Sent At / Gmail ID'] || '').trim();
  if (!matches.length || (oldQueueEvidence && oldQueueEvidence !== queueEvidence) ||
      matches.some(function(item) {
        const state = String(item.values['Delivery Status'] || '').trim().toUpperCase();
        const id = String(item.values['Provider Message ID'] || '').trim();
        return !['PENDING', 'SENT'].includes(state) || (id && id !== providerId);
      })) {
    throw new Error('Daily receipt conflicts with Sheets evidence at queue row ' + entry.sheetRow + '.');
  }
  const acceptanceNote = 'Resend accepted ' + acceptedAt + '.';
  matches.forEach(function(item) {
    const prior = String(item.values.Notes || '').trim();
    const parts = prior ? prior.split(' | ') : [];
    if (!parts.includes(acceptanceNote)) parts.push(acceptanceNote);
    historySheet.getRange(item.sheetRow, historyColumns['Provider Message ID']).setValue(providerId);
    historySheet.getRange(item.sheetRow, historyColumns.Notes).setValue(parts.join(' | '));
    historySheet.getRange(item.sheetRow, historyColumns['Delivery Status']).setValue('Sent');
    item.values['Provider Message ID'] = providerId;
    item.values['Delivery Status'] = 'Sent';
  });
  queueSheet.getRange(entry.sheetRow, queueColumns['Sent At / Gmail ID']).setValue(queueEvidence);
  queueSheet.getRange(entry.sheetRow, queueColumns.Notes)
    .setValue('Resend accepted; subscriber eligibility rechecked immediately before delivery.');
  queueSheet.getRange(entry.sheetRow, queueColumns.Status).setValue('Sent');
  SpreadsheetApp.flush();
  entry.values.Status = 'Sent';
}

function dispatchQueuedDailyBriefingsViaResendV1() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const mode = String(props.getProperty(ADB_RESEND.DAILY_MODE_PROPERTY) || 'CONTROLLED').toUpperCase();
    if (['CONTROLLED', 'LIVE'].indexOf(mode) < 0) throw new Error('Unsupported ADB_RESEND_DAILY_MODE: ' + mode);
    // Safe two-phase cutover: replacement dispatcher is inert with respect to
    // editorial layout until the approved generator has passed controlled QA.
    // Missing property defaults to STAGED; only explicit ENFORCE activates guard.
    const layoutGuardMode = String(props.getProperty('ADB_DAILY_LAYOUT_GUARD_MODE') || 'STAGED').trim().toUpperCase();
    if (['STAGED', 'ENFORCE'].indexOf(layoutGuardMode) < 0) {
      throw new Error('Unsupported ADB_DAILY_LAYOUT_GUARD_MODE: ' + layoutGuardMode);
    }
    const allowlist = new Set(String(props.getProperty(ADB_RESEND.DAILY_ALLOWLIST_PROPERTY) || '')
      .split(',').map(function(value) { return value.trim().toLowerCase(); }).filter(Boolean));
    if (mode === 'CONTROLLED' && !allowlist.size) {
      throw new Error('CONTROLLED mode requires ADB_RESEND_DAILY_ALLOWLIST.');
    }

    const database = SpreadsheetApp.openById(ADB_RESEND.PRODUCTION_DATABASE_ID);
    const intake = SpreadsheetApp.openById(ADB_RESEND.PRODUCTION_INTAKE_ID);
    adbValidateDailyDeliveryGates_(database, intake);

    const templates = adbRowsByHeader_(database.getSheetByName('Message Templates'));
    const dailyTemplates = templates.rows.filter(function(row) {
      return row['Template ID'] === ADB_RESEND.DAILY_TEMPLATE_ID &&
        String(row.Active).toUpperCase() === 'TRUE' && row.Environment === 'PRODUCTION';
    });
    if (dailyTemplates.length !== 1) {
      throw new Error('Expected exactly one active production ' + ADB_RESEND.DAILY_TEMPLATE_ID + ' template.');
    }

    const subscribers = adbRowsWithSheetRows_(database.getSheetByName('Subscribers'));
    adbResendRequireAdminStatusHeader_(subscribers.headers);
    const profilesById = adbResendIndexProfiles_(database);
    const activeByEmail = {};
    const activeByProfile = {};
    subscribers.rows.forEach(function(entry) {
      const row = entry.values;
      if (!adbResendSubscriberEligible_(row, profilesById)) return;
      const email = String(row.Email || '').trim().toLowerCase();
      const profileId = String(row['Profile ID'] || '').trim();
      if (!email || !profileId) return;
      (activeByEmail[email] = activeByEmail[email] || []).push(row);
      (activeByProfile[profileId] = activeByProfile[profileId] || []).push(row);
    });

    const queueSheet = database.getSheetByName('Outbound Messages');
    const queue = adbRowsWithSheetRows_(queueSheet);
    const requiredQueue = ['Message ID','Profile ID','Email','Template ID','Status','Subject',
      'Sent At / Gmail ID','Notes','Plain Text','HTML','Run ID'];
    requiredQueue.forEach(function(header) {
      if (queue.headers.indexOf(header) < 0) throw new Error('Outbound Messages is missing header: ' + header);
    });

    const historySheet = database.getSheetByName('Briefing History');
    const history = adbRowsWithSheetRows_(historySheet);
    const requiredHistory = ['Run ID','Profile ID','Notes','Delivery Status','Provider Message ID'];
    requiredHistory.forEach(function(header) {
      if (history.headers.indexOf(header) < 0) throw new Error('Briefing History is missing header: ' + header);
    });

    const queueColumns = adbHeaderColumns_(queue.headers);
    const historyColumns = adbHeaderColumns_(history.headers);

    const dailyRows = queue.rows.filter(entry => entry.values['Template ID'] === ADB_RESEND.DAILY_TEMPLATE_ID);
    const attempts = new Map();
    const messageCounts = new Map();
    const historyIdentityCounts = new Map();
    function historyIdentity(row) {
      return JSON.stringify([
        String(row['Run ID'] || '').trim(), String(row['Profile ID'] || '').trim()
      ]);
    }
    dailyRows.forEach(function(entry) {
      const id = String(entry.values['Message ID'] || '').trim();
      const identity = historyIdentity(entry.values);
      messageCounts.set(id, (messageCounts.get(id) || 0) + 1);
      historyIdentityCounts.set(identity, (historyIdentityCounts.get(identity) || 0) + 1);
    });
    const saved = props.getProperties();
    const savedKeys = new Set(Object.keys(saved).filter(key => key.startsWith(ADB_DAILY_ATTEMPT_PREFIX)));
    const reviewRows = [];
    let reconciled = 0;

    function matchingHistory(row) {
      const runId = String(row['Run ID'] || '').trim();
      const profileId = String(row['Profile ID'] || '').trim();
      if (!runId || !profileId) return [];
      return history.rows.filter(function(item) {
        return String(item.values['Run ID'] || '').trim() === runId &&
          String(item.values['Profile ID'] || '').trim() === profileId;
      });
    }

    // Repair confirmed receipts even if the subscriber is no longer eligible
    // or the layout guard blocks new sends. This path makes no provider call.
    if (savedKeys.size) dailyRows.forEach(function(entry) {
      const row = entry.values;
      const id = String(row['Message ID'] || '').trim();
      const key = ADB_DAILY_ATTEMPT_PREFIX + adbDailyAttemptDigest_(id);
      if (!Object.prototype.hasOwnProperty.call(saved, key)) return;
      savedKeys.delete(key);
      let attempt;
      try { attempt = JSON.parse(saved[key]); } catch (ignored) { attempt = null; }
      attempts.set(entry.sheetRow, {key: key, record: attempt});
      const validReceipt = attempt && typeof attempt.providerId === 'string' && attempt.providerId &&
        typeof attempt.acceptedAt === 'string' && Number.isFinite(Date.parse(attempt.acceptedAt));
      const pending = attempt && !Object.prototype.hasOwnProperty.call(attempt, 'providerId') &&
        !Object.prototype.hasOwnProperty.call(attempt, 'acceptedAt');
      let fingerprint;
      try { fingerprint = adbDailyAttemptFingerprint_(row); } catch (ignored) {}
      if (!attempt || !fingerprint || messageCounts.get(id) !== 1 ||
          historyIdentityCounts.get(historyIdentity(row)) !== 1 || attempt.fingerprint !== fingerprint ||
          !Number.isFinite(attempt.startedAt) || attempt.startedAt > Date.now() ||
          (!validReceipt && (!pending || Date.now() - attempt.startedAt >= ADB_DAILY_REPLAY_MS))) {
        reviewRows.push(entry.sheetRow);
        return;
      }
      if (validReceipt) {
        if (!['Queued', 'Sent'].includes(String(row.Status || '').trim())) {
          reviewRows.push(entry.sheetRow);
          return;
        }
        adbDailyRecordReceipt_(entry, matchingHistory(row), attempt,
          queueSheet, queueColumns, historySheet, historyColumns);
        props.deleteProperty(key);
        reconciled++;
      } else if (String(row.Status || '').trim() !== 'Queued') {
        reviewRows.push(entry.sheetRow);
      }
    });

    // A missing or renamed queue identity could otherwise appear to be a
    // fresh message. Preserve the journal and stop before any new send.
    if (savedKeys.size) {
      throw new Error('Unmatched daily delivery attempts require review: ' + savedKeys.size + '.');
    }

    // ADB editions contain day-relative weather and events. Reconcile saved
    // receipts above for any date, but never submit an older live edition,
    // including an uncertain attempt. Preserve the original rows and journal.
    const dispatchDate = Utilities.formatDate(new Date(), 'America/Chicago', 'yyyy-MM-dd');
    const withheldOutOfDateRuns = new Set();
    function hasCurrentLiveRun(row) {
      const messageId = String(row['Message ID'] || '').trim();
      if (!messageId.startsWith('DAILY-LIVE:')) return true;
      const runId = String(row['Run ID'] || '').trim();
      if (runId.startsWith(dispatchDate + '-')) return true;
      withheldOutOfDateRuns.add(runId || '[missing Run ID]');
      return false;
    }

    const blockedLayoutRuns = new Set();
    const blockedHistoryRuns = new Set();
    let layoutFailure = '';
    if (layoutGuardMode === 'ENFORCE') {
      // Validate all pending payloads before any new send, but limit rejection
      // to the affected Run ID so incomplete older editions cannot block later ones.
      if (typeof adbValidateDailyNewsletterPayload_ !== 'function') {
        throw new Error('Missing DailyNewsletterContract.gs: production dispatcher source parity failure.');
      }
      // An interrupted FAIL-all pass must never let a previously blocked Run ID
      // send on the next hourly invocation. The Notes marker persists independently
      // of partial queue status updates; write Notes before Status below.
      const previouslyBlockedRuns = new Set(queue.rows.filter(function(entry) {
        const row = entry.values;
        return row['Template ID'] === ADB_RESEND.DAILY_TEMPLATE_ID &&
          /^Rendering validation blocked delivery \(ADB-DAILY-HTML-1\.0\):/.test(
            String(row.Notes || ''));
      }).map(function(entry) {
        return String(entry.values['Run ID'] || '').trim();
      }).filter(Boolean));
      const invalidLayouts = [];
      const pendingLayouts = queue.rows.filter(function(entry) {
        const row = entry.values;
        return String(row.Status || '').trim() === 'Queued' &&
          row['Template ID'] === ADB_RESEND.DAILY_TEMPLATE_ID && hasCurrentLiveRun(row);
      });
      pendingLayouts.forEach(function(entry) {
        const queuedRunId = String(entry.values['Run ID'] || '').trim();
        if (queuedRunId && previouslyBlockedRuns.has(queuedRunId)) {
          invalidLayouts.push({
            sheetRow: entry.sheetRow,
            profileId: String(entry.values['Profile ID'] || '').trim(),
            runId: queuedRunId,
            problem: 'Run previously blocked by newsletter rendering validation.'
          });
          return;
        }
        try {
          adbValidateDailyNewsletterPayload_(
            String(entry.values.HTML || ''), String(entry.values['Plain Text'] || ''));
        } catch (error) {
          invalidLayouts.push({
            sheetRow: entry.sheetRow,
            profileId: String(entry.values['Profile ID'] || '').trim(),
            runId: String(entry.values['Run ID'] || '').trim(),
            problem: String(error.message || error)
          });
        }
      });
      if (invalidLayouts.length) {
        invalidLayouts.forEach(function(bad) { blockedLayoutRuns.add(bad.runId); });
        // Without identity, there is no safe way to attribute this rejection.
        if (blockedLayoutRuns.has('')) {
          throw new Error('Daily newsletter contract rejected a payload without a Run ID.');
        }
        pendingLayouts.forEach(function(entry) {
          if (!blockedLayoutRuns.has(String(entry.values['Run ID'] || '').trim())) return;
          // An unresolved attempt may already have been accepted by Resend.
          if (attempts.has(entry.sheetRow)) return;
          const row = entry.values;
          const failed = invalidLayouts.find(function(bad) { return bad.sheetRow === entry.sheetRow; });
          const reason = failed ? failed.problem :
            'Batch blocked because another queued daily payload violated the newsletter contract.';
          // Fail only queued siblings in a rejected run, never an existing Sent row.
          queueSheet.getRange(entry.sheetRow, queueColumns.Notes)
            .setValue(('Rendering validation blocked delivery (ADB-DAILY-HTML-1.0): ' + reason).slice(0,1000));
          queueSheet.getRange(entry.sheetRow, queueColumns.Status).setValue('Failed');
          history.rows.forEach(function(item) {
            const h = item.values;
            if (String(h['Profile ID'] || '').trim() !== String(row['Profile ID'] || '').trim() ||
                String(h['Run ID'] || '').trim() !== String(row['Run ID'] || '').trim() ||
                String(h['Delivery Status'] || '').trim().toUpperCase() !== 'PENDING' ||
                String(h['Provider Message ID'] || '').trim()) return;
            historySheet.getRange(item.sheetRow, historyColumns['Delivery Status']).setValue('Failed');
          });
        });
        layoutFailure = 'Daily newsletter contract rejected ' + invalidLayouts.length +
          ' queued editions; affected runs blocked before Resend: ' +
          invalidLayouts.map(function(bad) { return bad.runId + ': ' + bad.problem; })
            .join(' || ').slice(0,1400);
        Logger.log(layoutFailure);
      }
    }
    function eligibleDailyRecipient(row) {
      const email = String(row.Email || '').trim().toLowerCase();
      const profileId = String(row['Profile ID'] || '').trim();
      const emailMatches = activeByEmail[email] || [];
      const profileMatches = activeByProfile[profileId] || [];
      return (mode !== 'CONTROLLED' || allowlist.has(email)) &&
        emailMatches.length === 1 && profileMatches.length === 1 &&
        String(emailMatches[0]['Profile ID'] || '').trim() === profileId &&
        String(profileMatches[0].Email || '').trim().toLowerCase() === email;
    }

    // Check eligible siblings across each run before sending any of them.
    // Preserve original queue/history state and attempt keys for operator review.
    // This detects absent or conflicting history, not missing individual items
    // within a nonempty history set (which requires a verified run manifest).
    dailyRows.forEach(function(entry) {
      const row = entry.values;
      const runId = String(row['Run ID'] || '').trim();
      if (String(row.Status || '').trim() !== 'Queued' ||
          !hasCurrentLiveRun(row) || blockedLayoutRuns.has(runId) ||
          !eligibleDailyRecipient(row)) return;
      const matches = matchingHistory(row);
      if (!matches.length || matches.some(function(item) {
        return String(item.values['Delivery Status'] || '').trim().toUpperCase() !== 'PENDING' ||
          String(item.values['Provider Message ID'] || '').trim();
      })) blockedHistoryRuns.add(runId);
    });
    if (blockedHistoryRuns.has('')) {
      throw new Error('Queued daily edition has no Run ID for history reconciliation.');
    }

    let sent = 0;
    let skipped = 0;

    queue.rows.forEach(function(entry) {
      const row = entry.values;
      if (String(row.Status || '').trim() !== 'Queued' || row['Template ID'] !== ADB_RESEND.DAILY_TEMPLATE_ID ||
          reviewRows.includes(entry.sheetRow)) return;

      const messageId = String(row['Message ID'] || '').trim();
      const profileId = String(row['Profile ID'] || '').trim();
      const email = String(row.Email || '').trim().toLowerCase();
      const subject = String(row.Subject || '').trim();
      const textBody = String(row['Plain Text'] || '');
      const htmlBody = String(row.HTML || '');
      const runId = String(row['Run ID'] || '').trim();
      if (!hasCurrentLiveRun(row) || blockedLayoutRuns.has(runId) || blockedHistoryRuns.has(runId)) {
        skipped++;
        return;
      }

      if (!messageId || messageId.length > 256 || messageCounts.get(messageId) !== 1 ||
          !/^DAILY-(?:RESEND-QA|LIVE):/.test(messageId)) {
        throw new Error('Invalid daily Message ID at row ' + entry.sheetRow + '.');
      }
      if (!profileId || !email || !subject || !textBody.trim() || !htmlBody.trim() || !runId) {
        throw new Error('Incomplete daily payload at row ' + entry.sheetRow + '.');
      }
      if (textBody.length > ADB_RESEND.DAILY_MAX_BODY_CHARS || htmlBody.length > ADB_RESEND.DAILY_MAX_BODY_CHARS) {
        throw new Error('Daily payload exceeds the safe Sheets cell limit at row ' + entry.sheetRow + '.');
      }
      if (String(row['Sent At / Gmail ID'] || '').trim()) {
        throw new Error('Queued daily row already has a provider ID at row ' + entry.sheetRow + '.');
      }
      if (!eligibleDailyRecipient(row)) {
        if (attempts.has(entry.sheetRow)) reviewRows.push(entry.sheetRow);
        skipped++;
        return;
      }

      if (historyIdentityCounts.get(historyIdentity(row)) !== 1) {
        throw new Error('Multiple daily queue rows share history at queue row ' + entry.sheetRow + '.');
      }
      const historyMatches = matchingHistory(row);
      if (!historyMatches.length) {
        throw new Error('No Briefing History rows match Run ID ' + runId + ' and Profile ID ' + profileId + '.');
      }
      if (historyMatches.some(function(historyEntry) {
        return String(historyEntry.values['Delivery Status'] || '').trim().toUpperCase() !== 'PENDING' ||
          String(historyEntry.values['Provider Message ID'] || '').trim();
      })) {
        throw new Error('Briefing History is not in a clean Pending state for Run ID ' + runId + '.');
      }

      const prior = attempts.get(entry.sheetRow);
      const key = prior ? prior.key : ADB_DAILY_ATTEMPT_PREFIX + adbDailyAttemptDigest_(messageId);
      const attempt = prior ? prior.record : {
        startedAt: Date.now(),
        fingerprint: adbDailyAttemptFingerprint_(row)
      };
      // Recheck immediately before sending in case earlier rows consumed
      // the remaining time on the provider key.
      if (Date.now() - attempt.startedAt >= ADB_DAILY_REPLAY_MS) {
        reviewRows.push(entry.sheetRow);
        return;
      }
      if (!prior) props.setProperty(key, JSON.stringify(attempt));

      // Any thrown response can leave acceptance uncertain. Preserve the
      // attempt so a later invocation can replay the identical request.
      let result;
      try {
        result = adbSendEmailViaResend_(adbDailyDeliveryMessage_(row));
      } catch (error) {
        // A definite rejection on the first call keeps the established Failed
        // behavior. A rejection during replay says nothing about the first call.
        if (!prior && [400, 401, 403, 404, 422].includes(error.resendStatus)) {
          queueSheet.getRange(entry.sheetRow, queueColumns.Status).setValue('Failed');
          queueSheet.getRange(entry.sheetRow, queueColumns.Notes)
            .setValue('Resend failure: ' + String(error.message || error).slice(0, 500));
          historyMatches.forEach(function(item) {
            historySheet.getRange(item.sheetRow, historyColumns['Delivery Status']).setValue('Failed');
          });
          SpreadsheetApp.flush();
          props.deleteProperty(key);
        }
        throw error;
      }
      attempt.providerId = result.id;
      attempt.acceptedAt = new Date().toISOString();
      props.setProperty(key, JSON.stringify(attempt));

      adbDailyRecordReceipt_(entry, historyMatches, attempt,
        queueSheet, queueColumns, historySheet, historyColumns);
      props.deleteProperty(key);
      sent++;
    });

    const report = {mode: mode, sent: sent, skipped: skipped, transport: 'Resend',
      reconciled: reconciled, reviewRows: reviewRows,
      blockedLayoutRuns: Array.from(blockedLayoutRuns),
      blockedHistoryRuns: Array.from(blockedHistoryRuns),
      withheldOutOfDateRuns: Array.from(withheldOutOfDateRuns)};
    Logger.log(JSON.stringify(report));
    if (!sent && !reconciled && layoutFailure) throw new Error(layoutFailure);
    return report;
  } finally {
    lock.releaseLock();
  }
}

/** Promotes daily delivery only after an exact controlled P001 QA send. */
function promoteAdbResendDailyV1() {
  const props = PropertiesService.getScriptProperties();
  const currentMode = String(props.getProperty(ADB_RESEND.DAILY_MODE_PROPERTY) || 'CONTROLLED').toUpperCase();
  if (currentMode !== 'CONTROLLED') throw new Error('Promotion requires CONTROLLED mode. Current mode: ' + currentMode);

  const database = SpreadsheetApp.openById(ADB_RESEND.PRODUCTION_DATABASE_ID);
  const queue = adbRowsWithSheetRows_(database.getSheetByName('Outbound Messages'));
  const candidates = queue.rows.filter(function(entry) {
    const row = entry.values;
    return String(row['Message ID'] || '').indexOf('DAILY-RESEND-QA:P001:') === 0 && row.Status === 'Sent';
  });
  if (candidates.length !== 1) throw new Error('Expected exactly one Sent controlled P001 daily QA row.');
  const qa = candidates[0].values;
  const providerMatch = String(qa['Sent At / Gmail ID'] || '').match(/Resend ID ([0-9a-f-]{36})/i);
  if (!providerMatch) throw new Error('Controlled daily QA provider evidence is missing.');

  const history = adbRowsWithSheetRows_(database.getSheetByName('Briefing History'));
  const matchingHistory = history.rows.filter(function(entry) {
    return String(entry.values['Run ID'] || '').trim() === String(qa['Run ID'] || '').trim() &&
      String(entry.values['Profile ID'] || '').trim() === 'P001';
  });
  if (!matchingHistory.length || matchingHistory.some(function(entry) {
    return entry.values['Delivery Status'] !== 'Sent' || entry.values['Provider Message ID'] !== providerMatch[1];
  })) {
    throw new Error('Controlled daily QA history evidence is missing or inconsistent.');
  }

  adbRemoveDailyTriggers_();
  props.setProperty(ADB_RESEND.DAILY_MODE_PROPERTY, 'LIVE');
  ScriptApp.newTrigger('dispatchQueuedDailyBriefingsViaResendV1')
    .timeBased()
    .everyHours(1)
    .create();

  const report = {mode: 'LIVE', trigger: 'HOURLY', transport: 'Resend', rollback: 'pauseAdbResendDailyV1'};
  Logger.log(JSON.stringify(report));
  return report;
}

/** Stops scheduled daily delivery and returns the dispatcher to CONTROLLED. */
function pauseAdbResendDailyV1() {
  adbRemoveDailyTriggers_();
  PropertiesService.getScriptProperties().setProperty(ADB_RESEND.DAILY_MODE_PROPERTY, 'CONTROLLED');
  const report = {mode: 'CONTROLLED', trigger: 'NONE', transport: 'Resend'};
  Logger.log(JSON.stringify(report));
  return report;
}

function adbRemoveDailyTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    if (trigger.getHandlerFunction() === 'dispatchQueuedDailyBriefingsViaResendV1') {
      ScriptApp.deleteTrigger(trigger);
    }
  });
}

function adbValidateDailyDeliveryGates_(database, intake) {
  adbValidateResendDeliveryGates_(database, intake);
}

function adbRowsWithSheetRows_(sheet) {
  if (!sheet) throw new Error('Required sheet is missing.');
  const values = sheet.getDataRange().getDisplayValues();
  const headers = values[0].map(String);
  return {
    headers: headers,
    rows: values.slice(1).map(function(row, index) {
      return {
        sheetRow: index + 2,
        raw: row,
        values: headers.reduce(function(output, header, columnIndex) {
          output[header] = row[columnIndex];
          return output;
        }, {})
      };
    }).filter(function(entry) { return entry.raw.some(Boolean); })
  };
}

function adbHeaderColumns_(headers) {
  return headers.reduce(function(output, header, index) {
    output[header] = index + 1;
    return output;
  }, {});
}

function adbValidateWelcomeDeliveryGates_(database, intake) {
  const state = adbValidateResendDeliveryGates_(database, intake);
  if (state.cfg['Welcome Delivery Mode'] !== 'ENABLED') {
    throw new Error('Production welcome delivery gate is not enabled.');
  }
}

function adbValidateResendDeliveryGates_(database, intake) {
  const env = adbKeyValueSheet_(database.getSheetByName('Environment'));
  const cfg = adbKeyValueSheet_(intake.getSheetByName('Integration Config'));
  if (env.Environment !== 'PRODUCTION') throw new Error('Production environment mismatch.');
  if (env['Database ID'] !== ADB_RESEND.PRODUCTION_DATABASE_ID) throw new Error('Production database identity mismatch.');
  if (env['Schema Baseline'] !== 'GOOGLE-23-1') throw new Error('Production schema mismatch.');
  if (ADB_RESEND.SUPPORTED_INTAKE_MODES.indexOf(env['Intake Mode']) < 0) {
    throw new Error('Production intake mode mismatch.');
  }
  if (env['Allow External Delivery'] !== 'TRUE') throw new Error('Production external delivery is not enabled.');
  if (cfg.Environment !== 'PRODUCTION') throw new Error('Production intake identity mismatch.');
  if (cfg['Operational Production Database ID'] !== ADB_RESEND.PRODUCTION_DATABASE_ID) {
    throw new Error('Configured database identity mismatch.');
  }
  if (cfg['Processor Mode'] !== env['Intake Mode']) throw new Error('Processor mode mismatch.');
  if (cfg['Delivery Mode'] !== 'ENABLED') throw new Error('Production delivery gate is not enabled.');
  return {env: env, cfg: cfg};
}

function adbRowsByHeader_(sheet) {
  if (!sheet) throw new Error('Required sheet is missing.');
  const values = sheet.getDataRange().getDisplayValues();
  const headers = values[0].map(String);
  return {
    headers: headers,
    rows: values.slice(1).filter(function(row) { return row.some(Boolean); }).map(function(row) {
      return headers.reduce(function(output, header, index) { output[header] = row[index]; return output; }, {});
    })
  };
}

function adbKeyValueSheet_(sheet) {
  const table = adbRowsByHeader_(sheet);
  return table.rows.reduce(function(output, row) {
    const key = String(row[table.headers[0]] || '').trim();
    if (key) output[key] = String(row[table.headers[1]] || '').trim();
    return output;
  }, {});
}

function adbWelcomePlainText_() {
  return 'AUSTIN DAILY BRIEFING\n\n' +
    'WELCOME TO THE AUSTIN DAILY BRIEFING\n\n' +
    'Each morning, you\'ll get a short rundown of what\'s happening in Austin: city decisions, local business, development, and the things worth knowing that day.\n\n' +
    'WHAT TO EXPECT\n\n' +
    'Short.\nMost briefings take 5–7 minutes to read. Most editions begin with about five Top Stories. Key facts come first, and source links are always provided.\n\n' +
    'Personalized.\nMore for You is built from the topics you choose and the level of detail you want. The briefing adjusts to match.\n\n' +
    'Austin-first.\nThe shared briefing stays focused on Austin and developments consequential to the immediate area. Personalized items may reach beyond Austin when that context matches your selected interests.\n\n' +
    'YOUR SETTINGS\n\n' +
    'Everyone receives the shared Top Stories. Personalized sections use the interests and reading settings saved to your profile. If you’re new, your interests start at Normal with standard reading settings. You can change these anytime.\n\n' +
    'CUSTOMIZE MY BRIEFING\n\n' +
    'Choose your topics and reading style. It takes about 30 seconds, and you can change it anytime.\n\n' +
    'Customize my briefing\n' + ADB_RESEND.CUSTOMIZE_URL + '\n\n' +
    'CORRECTIONS, TIPS, AND FEEDBACK\n\n' +
    'Reply to this email and it goes to a human for review. If we got something wrong, tell us. If you know something we should be covering, tell us that too.\n\n' +
    'Austin Daily Briefing\n\n' +
    'Manage subscription\n' + ADB_RESEND.MANAGE_URL + '\n' +
    'Pause or unsubscribe\n' + ADB_RESEND.MANAGE_URL + '\n' +
    'Feedback\n' + ADB_RESEND.FEEDBACK_URL + '\n' +
    'Terms\n' + ADB_RESEND.TERMS_URL + '\n' +
    'Privacy\n' + ADB_RESEND.PRIVACY_URL;
}

function adbWelcomeHtml_() {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">' +
    '<style>@media only screen and (max-width:620px){.outer-pad{padding:0!important}.content-pad{padding-left:22px!important;padding-right:22px!important}.masthead-pad{padding:24px 18px 18px!important}.section{padding-top:30px!important;padding-bottom:30px!important}.welcome-title{font-size:30px!important;line-height:1.12!important}.footer-pad{padding-left:22px!important;padding-right:22px!important}.cta{display:block!important;width:auto!important;text-align:center!important}}</style>' +
    '</head><body style="margin:0;padding:0;background:#ece9e2;color:#181818;font-family:Arial,Helvetica,sans-serif;">' +
    '<div style="display:none!important;max-height:0;max-width:0;opacity:0;overflow:hidden;color:transparent;">Welcome to Austin Daily Briefing. Here is what to expect and how to personalize your briefing.</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background:#ece9e2;"><tr><td class="outer-pad" align="center" style="padding:28px 14px;">' +
    '<table role="presentation" width="620" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:620px;background:#fffefa;">' +
    '<tr><td class="masthead-pad" align="center" style="padding:30px 26px 22px;border-bottom:1px solid #dedad1;background:#fffefa;">' +
    '<img src="' + ADB_RESEND.MASTHEAD_URL + '" width="500" alt="Austin Daily Briefing" style="display:block;width:100%;max-width:500px;height:auto;border:0;outline:none;text-decoration:none;"></td></tr>' +
    '<tr><td class="content-pad" style="padding:0 34px;background:#fffefa;">' +

    '<div class="section" style="padding:38px 0 32px;border-bottom:1px solid #dedad1;">' +
    '<h1 class="welcome-title" style="margin:0;color:#181818;font-family:Georgia,\'Times New Roman\',serif;font-size:34px;line-height:1.08;font-weight:700;">Welcome to the Austin Daily Briefing</h1>' +
    '<p style="margin:18px 0 0;font-size:17px;line-height:1.6;color:#2a2926;">Each morning, you\'ll get a short rundown of what\'s happening in Austin: city decisions, local business, development, and the things worth knowing that day.</p></div>' +

    '<div class="section" style="padding:32px 0;border-bottom:1px solid #dedad1;">' +
    '<div style="margin:0 0 18px;color:#8f1717;font-family:\'Arial Narrow\',Arial,sans-serif;font-size:14px;font-weight:700;letter-spacing:1.3px;text-transform:uppercase;">WHAT TO EXPECT</div>' +
    '<p style="margin:0 0 16px;font-size:16px;line-height:1.58;color:#2a2926;"><strong>Short.</strong> Most briefings take 5–7 minutes to read. Most editions begin with about five <em>Top Stories</em>. Key facts come first, and source links are always provided.</p>' +
    '<p style="margin:0 0 16px;font-size:16px;line-height:1.58;color:#2a2926;"><strong>Personalized.</strong> <em>More for You</em> is built from the topics you choose and the level of detail you want. The briefing adjusts to match.</p>' +
    '<p style="margin:0;font-size:16px;line-height:1.58;color:#2a2926;"><strong>Austin-first.</strong> The shared briefing stays focused on Austin and developments consequential to the immediate area. Personalized items may reach beyond Austin when that context matches your selected interests.</p></div>' +

    '<div class="section" style="padding:32px 0;border-bottom:1px solid #dedad1;">' +
    '<div style="margin:0 0 12px;color:#8f1717;font-family:\'Arial Narrow\',Arial,sans-serif;font-size:14px;font-weight:700;letter-spacing:1.3px;text-transform:uppercase;">YOUR SETTINGS</div>' +
    '<div style="padding:18px;border:1px solid #dedad1;background:#fffefa;"><p style="margin:0;font-size:16px;line-height:1.58;color:#2a2926;">Everyone receives the shared Top Stories. Personalized sections use the interests and reading settings saved to your profile. If you’re new, your interests start at Normal with standard reading settings. You can change these anytime.</p></div></div>' +

    '<div class="section" style="padding:32px 0;border-bottom:1px solid #dedad1;">' +
    '<div style="margin:0 0 10px;color:#8f1717;font-family:\'Arial Narrow\',Arial,sans-serif;font-size:14px;font-weight:700;letter-spacing:1.3px;text-transform:uppercase;">CUSTOMIZE MY BRIEFING</div>' +
    '<p style="margin:0;font-size:16px;line-height:1.58;color:#2a2926;">Choose your topics and reading style. It takes about 30 seconds, and you can change it anytime.</p>' +
    '<p style="margin:20px 0 0;"><a class="cta" href="' + ADB_RESEND.CUSTOMIZE_URL + '" style="display:inline-block;min-height:44px;box-sizing:border-box;padding:13px 18px;background:#db2d2d;color:#fffefa;font-family:\'Arial Narrow\',Arial,sans-serif;font-size:16px;font-weight:700;text-decoration:none;">Customize my briefing</a></p></div>' +

    '<div class="section" style="padding:32px 0 36px;">' +
    '<div style="margin:0 0 10px;color:#8f1717;font-family:\'Arial Narrow\',Arial,sans-serif;font-size:14px;font-weight:700;letter-spacing:1.3px;text-transform:uppercase;">CORRECTIONS, TIPS, AND FEEDBACK</div>' +
    '<p style="margin:0;font-size:16px;line-height:1.58;color:#2a2926;">Reply to this email and it goes to a human for review. If we got something wrong, tell us. If you know something we should be covering, tell us that too.</p>' +
    '<p style="margin:20px 0 0;font-size:16px;font-weight:700;line-height:1.5;color:#181818;">Austin Daily Briefing</p></div>' +
    '</td></tr>' +

    '<tr><td class="footer-pad" align="center" style="padding:30px 34px;background:#181818;color:#fffefa;text-align:center;">' +
    '<img src="' + ADB_RESEND.FOOTER_MARK_URL + '" width="72" alt="ADB" style="display:block;width:72px;height:auto;border:0;margin:0 auto;">' +
    '<p style="margin:18px 0 0;font-size:15px;line-height:1.9;">' +
    '<a href="' + ADB_RESEND.MANAGE_URL + '" style="color:#fffefa;text-decoration:underline;">Manage subscription</a> · ' +
    '<a href="' + ADB_RESEND.MANAGE_URL + '" style="color:#fffefa;text-decoration:underline;">Pause or unsubscribe</a> · ' +
    '<a href="' + ADB_RESEND.FEEDBACK_URL + '" style="color:#fffefa;text-decoration:underline;">Feedback</a> · ' +
    '<a href="' + ADB_RESEND.TERMS_URL + '" style="color:#fffefa;text-decoration:underline;">Terms</a> · ' +
    '<a href="' + ADB_RESEND.PRIVACY_URL + '" style="color:#fffefa;text-decoration:underline;">Privacy</a></p></td></tr>' +
    '</table></td></tr></table></body></html>';
}
