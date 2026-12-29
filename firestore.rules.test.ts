import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const rulesText = fs.readFileSync(rulesPath, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as {
  entities: Record<
    string,
    {
      properties: Record<string, { maxLength?: number; minLength?: number; enum?: string[] }>;
      required: string[];
    }
  >;
  firestore: Record<string, { schema: { $ref: string } }>;
};

test('Firestore rules enforce default-deny safety net (Pillar 1)', () => {
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('Firestore rules never allow unauthenticated writes or public user list (Dirty Dozen #1, #10)', () => {
  assert.match(rulesText, /match \/users\/\{userId\}[\s\S]*?allow list: if isAdmin\(\);/);
  assert.match(rulesText, /match \/accessGrants\/\{grantId\}[\s\S]*?allow list: if isAdmin\(\);/);
  assert.match(rulesText, /match \/appConfig\/\{configId\}[\s\S]*?allow list: if false;/);
  assert.match(
    rulesText,
    /match \/appConfig\/\{configId\}[\s\S]*?allow get: if isSignedIn\(\) && isValidId\(configId\) && configId == 'global';/,
  );
});

test('Firestore rules prevent privilege escalation on create and update (Dirty Dozen #2, #3)', () => {
  assert.match(
    rulesText,
    /incoming\(\)\.role == 'geral'\s*\|\|\s*\(isBootstrappedAdmin\(\) && incoming\(\)\.role == 'admin'\)\s*\|\|\s*hasMatchingGrantRole\(incoming\(\)\.role\)/,
  );
  assert.match(
    rulesText,
    /isOwner\(userId\) && incoming\(\)\.role == existing\(\)\.role && incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly\(\['displayName', 'updatedAt'\]\)/,
  );
  assert.match(
    rulesText,
    /allow delete: if isAdmin\(\) && isValidId\(userId\) && userId != request\.auth\.uid;/,
  );
});

test('Firestore rules enforce strict schema allowlists, immutability, and server timestamps (Dirty Dozen #4, #5, #6, #7, #8, #9, #12)', () => {
  assert.match(rulesText, /data\.keys\(\)\.hasOnly\(\['uid', 'email', 'displayName', 'role', 'createdAt', 'updatedAt'\]\)/);
  assert.match(
    rulesText,
    /data\.keys\(\)\.hasOnly\(\['grantId', 'email', 'role', 'note', 'createdByUid', 'createdAt', 'updatedAt'\]\)/,
  );
  assert.match(
    rulesText,
    /data\.keys\(\)\.hasOnly\(\['configId', 'onlyLvlActive', 'updatedByUid', 'updatedAt'\]\)/,
  );
  assert.match(rulesText, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rulesText, /incoming\(\)\.updatedAt == request\.time/);
  assert.match(rulesText, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);
  assert.match(rulesText, /incoming\(\)\.uid == existing\(\)\.uid/);
  assert.match(rulesText, /incoming\(\)\.email == existing\(\)\.email/);
  assert.match(rulesText, /data\.displayName is string && data\.displayName\.size\(\) <= 120/);
  assert.match(rulesText, /data\.note is string && data\.note\.size\(\) <= 200/);
  assert.match(rulesText, /isValidId\(id\)[\s\S]*?id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);
});

test('Firestore rules prevent grant delimiter-collision snooping (Dirty Dozen #11)', () => {
  assert.match(
    rulesText,
    /grantId == emailToGrantId\(request\.auth\.token\.email\)\s*&&\s*\(resource == null \|\| existing\(\)\.email\.lower\(\) == request\.auth\.token\.email\.lower\(\)\)/,
  );
  assert.match(
    rulesText,
    /get\(\/databases\/\$\(database\)\/documents\/accessGrants\/\$\(emailToGrantId\(request\.auth\.token\.email\)\)\)\.data\.email\.lower\(\) == request\.auth\.token\.email\.lower\(\)/,
  );
});

test('firebase-blueprint.json matches all three collections and field limits verbatim', () => {
  assert.deepEqual(Object.keys(blueprint.firestore).sort(), [
    '/accessGrants/{grantId}',
    '/appConfig/{configId}',
    '/users/{userId}',
  ]);
  assert.equal(blueprint.entities.UserProfile.properties.displayName.maxLength, 120);
  assert.equal(blueprint.entities.AccessGrant.properties.note.maxLength, 200);
  assert.deepEqual(blueprint.entities.UserProfile.properties.role.enum, [
    'admin',
    'especial',
    'geral',
  ]);
  assert.deepEqual(blueprint.entities.AppConfig.properties.configId.enum, ['global']);
});
