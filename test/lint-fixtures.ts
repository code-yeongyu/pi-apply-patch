import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Run separately from Vitest: npm consumers need Node, not a Bun installation.
const invalid = {
	"src/any.ts": ["typescript(no-explicit-any)", "export type Payload = any;"],
	"src/assertion.ts": ["typescript(no-non-null-assertion)", "export const first = (a: string[]) => a[0]!;"],
	"src/const.ts": ["eslint(prefer-const)", "let value = 1; export const result = value;"],
	"src/import.ts": [
		"typescript(consistent-type-imports)",
		'import { Stats } from "node:fs"; export type Info = Stats;',
	],
	"src/inline.ts": [
		"typescript(no-import-type-side-effects)",
		'import { type Stats } from "node:fs"; export type Info = Stats;',
	],
	"src/export.ts": ["typescript(consistent-type-exports)", "type Info = string; export { Info };"],
	"src/compare.ts": ["eslint(eqeqeq)", "export const zero = (n: number) => n == 0;"],
	"src/assign.ts": ["eslint(no-restricted-syntax)", "export const add = (n: number) => 1 + (n = 2);"],
	"src/arguments.ts": ["eslint(no-restricted-syntax)", "export function count() { return arguments.length; }"],
	"src/arrow.ts": ["eslint(no-restricted-syntax)", "export const value = function () { return 1; };"],
	"src/order.ts": ["eslint(sort-imports)", 'import { sep, join } from "node:path"; export const value = join(sep);'],
	"src/implicit.ts": ["eslint(no-restricted-syntax)", "export function count() { let n; n = 1; return n; }"],
	"src/static.ts": ["eslint(no-restricted-syntax)", "export class Store { static self() { return this; } }"],
	"src/continue.ts": ["eslint(no-restricted-syntax)", "export function loop(n: number) { while (n--) { continue; } }"],
	"src/key.ts": ["eslint(no-restricted-syntax)", "export const data = { 0xFF: 1 };"],
	"src/raw.ts": ["eslint(no-restricted-syntax)", "export const text = String.raw`plain`;"],
	"src/case.ts": ["eslint(no-restricted-syntax)", 'export const match = (s: string) => s.toUpperCase() === "foo";'],
	"src/enum.ts": ["eslint(no-restricted-syntax)", "export enum Choice { Yes, No }"],
	"src/unsafe.ts": ["typescript(no-unsafe-function-type)", "export type Handler = Function;"],
	"src/fallthrough.ts": [
		"eslint(no-fallthrough)",
		"export function choose(n: number) { switch (n) { case 0: n++; case 1: return n; } }",
	],
	"src/var.ts": ["eslint(no-var)", "export var value = 1;"],
	"src/prototype.ts": ["eslint(no-prototype-builtins)", 'export const ok = (v: object) => v.hasOwnProperty("key");'],
	"src/spread.ts": ["oxc(no-accumulating-spread)", "export const copy = [1].reduce((a, b) => [...a, b], []);"],
	"src/callback.ts": ["eslint(array-callback-return)", "export const result = [1].map(() => {});"],
	"src/compare-self.ts": ["eslint(no-self-compare)", "export const check = (n: number) => n === n;"],
	"src/ignore.ts": ["typescript(ban-ts-comment)", "// @ts-ignore\nexport const value = 1;"],
	"src/await.ts": ["typescript(await-thenable)", "export async function read() { return await 1; }"],
	"src/unused.ts": ["eslint(no-unused-vars)", 'import { readFile } from "node:fs";'],
	"src/debug.ts": ["eslint(no-debugger)", "debugger;"],
	"test/focus.test.ts": ["vitest(no-focused-tests)", 'import { it } from "vitest"; it.only("focused", () => {});'],
	"test/skip.test.ts": ["vitest(no-disabled-tests)", 'import { it } from "vitest"; it.skip("skipped", () => {});'],
	"test/hooks.test.ts": [
		"vitest(no-duplicate-hooks)",
		'import { beforeEach } from "vitest"; beforeEach(() => {}); beforeEach(() => {});',
	],
	"test/export.test.ts": [
		"eslint(no-restricted-syntax)",
		'import { it } from "vitest"; export const value = 1; it("test", () => {});',
	],
} as const;

const directory = mkdtempSync(join(tmpdir(), "pi-apply-patch-lint-"));
function run(args: string[], expected: number): string {
	const { status, stdout, stderr } = spawnSync(process.execPath, args, { cwd: directory, encoding: "utf8" });
	assert.equal(status, expected, `${args.join(" ")}\n${stdout}\n${stderr}`);
	return stdout;
}

try {
	for (const config of [".oxlintrc.json", ".oxfmtrc.json"]) {
		copyFileSync(config, join(directory, config));
	}
	mkdirSync(join(directory, "src"));
	mkdirSync(join(directory, "test"));
	// The four deliberate exceptions in the original configuration must still pass.
	writeFileSync(
		join(directory, "src/allowed.ts"),
		'import path from "path";\nexport interface Empty {}\nexport const sep = path["sep"];\nexport const ansi = /\\x1b/;\n',
	);
	const lint = ["lint", "--no-script", "--type-aware", "--deny-warnings", "--format=json", "src", "test"];
	run(lint, 0);
	for (const [file, [, source]] of Object.entries(invalid)) {
		writeFileSync(join(directory, file), source);
	}
	const { diagnostics }: { diagnostics: { filename: string; code: string; severity: string }[] } = JSON.parse(
		run(lint, 1),
	);
	for (const [file, [code]] of Object.entries(invalid)) {
		assert(
			diagnostics.some((d) => d.filename === file && d.code === code && d.severity === "error"),
			`${file}: expected ${code}`,
		);
	}

	const file = "src/format.ts";
	writeFileSync(
		join(directory, file),
		"import x from './x.js';import path from 'node:path';\n\nexport function greet(){return 'hello'}",
	);
	run(["fmt", "--no-script", "--check", file], 1);
	run(["fmt", "--no-script", file], 0);
	assert.equal(
		readFileSync(join(directory, file), "utf8"),
		'import path from "node:path";\n\nimport x from "./x.js";\n\nexport function greet() {\n\treturn "hello";\n}\n',
	);
	run(["fmt", "--no-script", "--check", file], 0);
	console.log(`${Object.keys(invalid).length} lint violations, 4 exceptions and formatting verified`);
} finally {
	rmSync(directory, { recursive: true, force: true });
}
