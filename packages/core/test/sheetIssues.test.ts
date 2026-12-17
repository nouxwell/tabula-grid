import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
	CellChecks,
	CHECK_SOURCE,
	ModuleSchema,
	RowStore,
	SheetIssues,
	SheetValidator,
	type CheckedRow,
	type ReportedIssue
} from "../src/index.js"

const schema = ModuleSchema.from({
	module: "reported",
	schemaVersion: 1,
	fields: [
		{ key: "code", type: "string", label: "Ürün Kodu", required: true },
		{ key: "barcode", type: "string", label: "Barkod", rules: [{ rule: "unique" }] }
	]
})

function setup() {
	const store = new RowStore({
		rows: ["a", "b", "c"].map(rowId => ({ rowId, values: { code: rowId.toUpperCase(), barcode: null } }))
	})
	const issues = new SheetIssues(new SheetValidator(schema, store), store, schema)

	return { store, issues }
}

describe("SheetIssues", () => {
	it("puts what others found beside its own checks", () => {
		const { store, issues } = setup()

		store.setCells([
			{ rowId: "a", field: "barcode", value: "1" },
			{ rowId: "a", field: "code", value: null }
		])

		expect(
			issues.report("import", [
				{ rowId: "b", message: "Satır alınamadı" },
				{ rowId: "c", field: "barcode", message: "Barkod kullanılıyor", code: "taken" },
				{ rowId: "gone", message: "Bu satır yok" }
			])
		).toBe(2)
		expect(issues.summary()).toEqual({ errors: 3, warnings: 0, stale: 0, rows: 3 })
		expect(issues.rowIssues("b").map(issue => issue.message)).toEqual(["Satır alınamadı"])
		expect(issues.issuesAt("c", "barcode").map(issue => [issue.code, issue.source])).toEqual([["taken", "import"]])
		expect(["a", "b", "c"].map(rowId => issues.hasErrors(rowId))).toEqual([true, true, true])
	})

	it("lets go of what was reported once the user changes what it is about", () => {
		const { store, issues } = setup()
		const found: ReportedIssue[] = [
			{ rowId: "a", message: "satır" },
			{ rowId: "b", field: "barcode", message: "hücre" },
			{ rowId: "c", field: "barcode", message: "hücre" }
		]

		issues.report("import", found)
		store.setCell("b", "code", "B2")
		expect(issues.hasErrors("b")).toBe(true)

		store.setCell("a", "barcode", "1")
		store.setCell("b", "barcode", "2")
		store.removeRows(["c"])
		expect(issues.reported()).toEqual([])
		expect(issues.summary().errors).toBe(0)
	})

	it("replaces what one source said, on all rows or on those given, and leaves the others'", () => {
		const { issues } = setup()

		issues.report("import", [{ rowId: "a", message: "eski" }])
		issues.report("check", [
			{ rowId: "a", message: "1" },
			{ rowId: "b", message: "2" }
		])
		issues.report("check", [], ["a"])
		expect(issues.reported("check").map(issue => issue.rowId)).toEqual(["b"])
		expect(issues.reported("import")).toHaveLength(1)

		issues.clear("import")
		expect(issues.reported().map(issue => issue.source)).toEqual(["check"])
	})

	it("does not count a warning as an error", () => {
		const { issues } = setup()

		issues.report("import", [{ rowId: "a", message: "dikkat", severity: "warning" }])
		expect(issues.hasErrors("a")).toBe(false)
		expect(issues.hasIssues("a")).toBe(true)
	})
})

describe("CellChecks", () => {
	beforeEach(() => void vi.useFakeTimers())
	afterEach(() => void vi.useRealTimers())

	function asking(answer?: (rows: readonly CheckedRow[]) => Promise<ReportedIssue[]>) {
		const { store, issues } = setup()
		const asked: string[][] = []
		const checks = new CellChecks({
			store,
			issues,
			adapter: {
				fields: ["barcode"],
				check: async rows => {
					asked.push(rows.map(row => `${row.rowId}:${String(row.values.barcode)}`))

					return answer
						? answer(rows)
						: rows
								.filter(row => row.values.barcode === "869")
								.map(row => ({ rowId: row.rowId, field: "barcode", message: "kullanılıyor" }))
				}
			}
		})

		return { store, issues, checks, asked }
	}

	it("asks once about all the rows changed together, and marks what it is told", async () => {
		const { store, issues, checks, asked } = asking()

		store.setCells([
			{ rowId: "a", field: "barcode", value: "869" },
			{ rowId: "b", field: "barcode", value: "870" }
		])
		store.setCell("c", "code", "C2")
		expect(checks.pending).toBe(2)
		expect(asked).toEqual([])

		await vi.advanceTimersByTimeAsync(500)
		expect(asked).toEqual([["a:869", "b:870"]])
		expect(checks.pending).toBe(0)
		expect(issues.reported(CHECK_SOURCE).map(issue => issue.rowId)).toEqual(["a"])

		store.setCell("a", "barcode", null)
		await vi.advanceTimersByTimeAsync(500)
		expect(asked).toHaveLength(1)
		expect(issues.reported()).toEqual([])
	})

	it("settles at once when asked to, without waiting for the pause", async () => {
		const { store, checks, issues } = asking()

		store.setCell("a", "barcode", "869")
		await checks.settled()
		expect(issues.hasErrors("a")).toBe(true)
	})

	it("lets an answer go when the cell changed meanwhile, and asks again", async () => {
		let release = (): void => undefined
		const { store, checks, issues, asked } = asking(
			rows =>
				new Promise(resolve => {
					release = () => resolve(rows.map(row => ({ rowId: row.rowId, field: "barcode", message: "eski" })))
				})
		)

		store.setCell("a", "barcode", "869")
		await vi.advanceTimersByTimeAsync(500)
		store.setCell("a", "barcode", "870")
		release()
		await vi.advanceTimersByTimeAsync(0)
		expect(issues.reported()).toEqual([])
		expect(checks.pending).toBe(1)

		await vi.advanceTimersByTimeAsync(500)
		expect(asked).toEqual([["a:869"], ["a:870"]])
		release()
		await vi.advanceTimersByTimeAsync(0)
		expect(issues.reported()).toHaveLength(1)
	})

	it("leaves the sheet as it is when the question cannot be asked", async () => {
		const { store, checks, issues } = asking(() => Promise.reject(new Error("offline")))

		store.setCell("a", "barcode", "869")
		await checks.settled()
		expect(checks.failed).toBe(true)
		expect(checks.pending).toBe(0)
		expect(issues.summary().errors).toBe(0)
	})
})
