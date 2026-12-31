const { test } = require("node:test");
const assert = require("node:assert/strict");
const { load } = require("./load-ts.cjs");
const { appOriginFromRequest } = load("src/server/app-origin.ts");
const { decodeSchoolState } = load(
  "src/server/persistence/school-state.ts",
);
const { profileForAccount } = load("src/server/forms/export.ts");

function request(url, protoHeader) {
  const parsed = new URL(url);
  return {
    url,
    headers: {
      get(name) {
        if (name === "x-forwarded-proto") return protoHeader ?? null;
        if (name === "host") return parsed.host;
        return null;
      },
    },
  };
}

test("the app origin always joins protocol and host with '://'", () => {
  // With x-forwarded-proto (behind the preview proxy).
  assert.equal(
    appOriginFromRequest(request("http://10.0.0.1:3000/reset", "https")),
    "https://10.0.0.1:3000",
  );
  // Without the header, the request's own protocol is used.
  assert.equal(
    appOriginFromRequest(request("https://portal.example.test/api/x")),
    "https://portal.example.test",
  );
  // Plain local development.
  assert.equal(
    appOriginFromRequest(request("http://localhost:3000/api/y")),
    "http://localhost:3000",
  );
  // The protocol/host pair must never come out joined without the colon.
  const origin = appOriginFromRequest(request("http://localhost:3000/x"));
  assert.ok(/^[a-z]+:\/\//.test(origin), `origin must contain '://' — got ${origin}`);
  assert.doesNotMatch(origin, /^[a-z]+\/\//);
});

test("APP_ORIGIN wins when configured and trailing slashes are trimmed", () => {
  assert.equal(
    appOriginFromRequest(request("http://localhost:3000/x"), {
      APP_ORIGIN: "https://practicum.school.example",
    }),
    "https://practicum.school.example",
  );
  assert.equal(
    appOriginFromRequest(request("http://localhost:3000/x"), {
      APP_ORIGIN: "https://practicum.school.example/",
    }),
    "https://practicum.school.example",
  );
});

test("decodeSchoolState removes duplicate records, keeping the first copy", () => {
  const first = { id: "form-1", title: "Real form", status: "published" };
  const clone = { id: "form-1", title: "Duplicate copy", status: "draft" };
  const other = { id: "form-2", title: "Other form", status: "draft" };
  const raw = JSON.stringify({
    students: [{ id: "s1", name: "A" }, { id: "s1", name: "A again" }],
    journals: [
      { id: "j1", studentId: "s1" },
      { id: "j1", studentId: "s1" },
    ],
    formDocuments: [first, clone, other],
    timeLogs: [],
  });
  const data = decodeSchoolState(raw);
  // The React "two children with the same key, form-1" warning came from a
  // list rendering a state that carried a record twice.
  const formIds = data.formDocuments.map((f) => f.id);
  assert.equal(new Set(formIds).size, formIds.length, "form ids must be unique");
  assert.equal(data.formDocuments.length, 2);
  assert.equal(data.formDocuments[0].title, "Real form");
  assert.equal(data.students.length, 1);
  assert.equal(data.journals.length, 1);
});

test("profileForAccount matches by profileId and role, not the account UUID", () => {
  const data = decodeSchoolState(
    JSON.stringify({
      students: [],
      coordinators: [
        {
          id: "coord-1",
          name: "Self-signup Coordinator",
          accountStatus: "active",
        },
      ],
      supervisors: [],
      companies: [],
    }),
  );
  // A coordinator who signed up themselves: random account UUID, profileId
  // points at the coordinator profile.
  const found = profileForAccount(data, {
    profileId: "coord-1",
    role: "coordinator",
  });
  assert.ok(found, "profile must be found via profileId + role");
  assert.equal(found.name, "Self-signup Coordinator");
  // The old matcher (u.id === account uuid) would return undefined and 403.
  assert.equal(
    data.coordinators.find((u) => u.id === "00000000-not-a-profile-id"),
    undefined,
  );
  // Wrong role must not match.
  assert.equal(
    profileForAccount(data, { profileId: "coord-1", role: "supervisor" }),
    undefined,
  );
});
