// Run with: node --test tests/
// Tests reading Minilogue XD programs (Korg librarian files) and the value each CC gets from them. Made-up programs only.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(root, "src", "editor.html"), "utf8");
const core = html.slice(html.indexOf("/*CORE-START*/"), html.indexOf("/*CORE-END*/"));
const X = new Function(core + "; return { readXdFile, xdValues, xdValueText, XD_AT, MINILOGUE_XD, makeZip };")();
const te = new TextEncoder();

function program(name, set = {}) {
  const b = new Uint8Array(1024);
  b.set(te.encode("PROG" + name));
  b[89] = 1;
  for (const [o, v] of Object.entries(set)) b[o] = v;
  return b;
}
const knob = (o, v) => ({ [o]: v & 255, [o + 1]: v >> 8 });
function file(programs, product = "minilogue xd") {
  const nm = (i) => "Prog_" + String(i).padStart(3, "0") + ".prog_bin";
  const xml = "<KorgMSLibrarian_Data><Product>" + product + "</Product>" + programs.map((_, i) => "<ProgramData><ProgramBinary>" + nm(i) + "</ProgramBinary></ProgramData>").join("") + "</KorgMSLibrarian_Data>";
  return X.makeZip([...programs.map((data, i) => ({ name: nm(i), data })), { name: "FileInformation.xml", data: te.encode(xml) }]);
}

test("every CC the editor names on channel 9 has a place in the program", () => {
  assert.deepEqual(Object.keys(X.XD_AT), Object.keys(X.MINILOGUE_XD));
  for (const v of Object.values(X.xdValues(new Uint8Array(1024).fill(255)))) assert.ok(v >= 0 && v <= 127);
});

test("knobs are 10 bits, low byte first; switches are spread over 0-127", () => {
  const v = X.xdValues(program("A", { ...knob(60, 1023), ...knob(62, 512), ...knob(151, 1024), 17: 99, 22: 2, 23: 1, 34: 1, 89: 5, 100: 19 }));
  assert.equal(v[43], 127);
  assert.equal(v[44], 64);
  assert.equal(v[107], 127, "dry/wet goes to 1024");
  assert.equal(v[5], 99);
  assert.equal(v[50], 127);
  assert.equal(v[48], 42);
  assert.equal(v[80], 127);
  assert.equal(v[81], 0);
  assert.equal(v[88], 127);
  assert.equal(v[89], 127);
});

test("multi shape and mod FX sub type follow the program's own types", () => {
  const set = { ...knob(42, 80), ...knob(44, 160), ...knob(46, 240), 91: 1, 92: 7 };
  assert.deepEqual([0, 1, 2].map((t) => X.xdValues(program("A", { ...set, 38: t }))[54]), [10, 20, 30]);
  assert.equal(X.xdValues(program("A", { ...set, 89: 2 }))[96], 64);
  assert.equal(X.xdValues(program("A", { ...set, 89: 3 }))[96], 127);
});

test("values in words", () => {
  assert.equal(X.xdValueText(50, 127), "Saw (127)");
  assert.equal(X.xdValueText(94, 0), "off");
  assert.equal(X.xdValueText(43, 77), "77");
});

test("a library lists its programs with their slots, without the empty ones", async () => {
  const list = await X.readXdFile(file([program("Warm Pad"), program("Init Program"), program("Bass", knob(60, 400))]));
  assert.deepEqual(list.map((p) => [p.slot, p.name]), [[1, "Warm Pad"], [3, "Bass"]]);
  assert.equal(list[1].v[43], 50);
  assert.equal((await X.readXdFile(file([program("Init Program")]))).length, 1);
});

test("files that are not for the minilogue xd are refused", async () => {
  await assert.rejects(X.readXdFile(file([program("A")], "prologue")), /prologue/);
  await assert.rejects(X.readXdFile(X.makeZip([{ name: "a.syx", data: new Uint8Array(3) }])), /not a Korg/);
  await assert.rejects(X.readXdFile(new Uint8Array(50)), /zip/);
});
