import { describe, expect, it } from "vitest"
import {
	LookupResolver,
	ModuleSchema,
	readCellRows,
	readSheetFile,
	RowStore,
	SEEN_SHEET,
	SheetChanges,
	SheetValidator,
	VALUE_SETTINGS,
	writeSheetFile,
	type LookupAdapters,
	type XlsxModule
} from "../src/index.js"

const schema = ModuleSchema.from({
	module: "products",
	schemaVersion: 1,
	title: "Ürünler [2026]",
	fields: [
		{ key: "code", type: "string", label: "Ürün Kodu", required: true },
		{ key: "price", type: "decimal", label: "Fiyat", decimals: 2 },
		{ key: "until", type: "date", label: "Geçerlilik" },
		{ key: "active", type: "bool", label: "Aktif" },
		{ key: "unit", type: "options", label: "Birim", options: [{ value: "PCS", label: "ADET" }] },
		{ key: "account", type: "lookup", label: "Hesap", lookup: "account" }
	]
})
const settings = VALUE_SETTINGS.tr

describe("rows given as an Excel file's cells", () => {
	it("are read as the file itself would be", () => {
		const rows = readCellRows(
			[
				{
					rowId: "7",
					cells: { code: "00123", price: 1250.5, active: true, unit: "ADET", account: "153.01", until: null }
				},
				{ rowId: "8", cells: { code: "B", price: 0, active: "Hayır", unit: "KUTU", other: "x" } }
			],
			{ schema, settings }
		)

		expect(rows).toEqual([
			{ rowId: "7", values: { code: "00123", price: "1250.5", active: true, unit: "PCS", account: "153.01" } },
			// A unit the field does not have stays as it came, for the sheet to mark.
			{ rowId: "8", values: { code: "B", price: "0", active: false, unit: "KUTU" } }
		])
	})
})

type Table = unknown[][]

/** SheetJS as far as the package uses it: a book is its tables, and a written one is kept to look at. */
function fakeXlsx(sheets: Record<string, Table> = {}) {
	const written: { name: string; rows: Table; hidden: unknown }[] = []
	const books: object[] = []
	const xlsx = {
		read: () => ({ SheetNames: Object.keys(sheets), Sheets: sheets }),
		write: (book: object) => {
			books.push(book)

			return new ArrayBuffer(4)
		},
		utils: {
			sheet_to_json: (sheet: Table) => sheet,
			aoa_to_sheet: (rows: Table) => ({ rows }),
			book_new: () => ({}),
			book_append_sheet: (_book: object, sheet: { rows: Table; "!rows"?: unknown }, name: string) =>
				written.push({ name, rows: sheet.rows, hidden: sheet["!rows"] })
		}
	} as unknown as XlsxModule

	return { xlsx, written, books }
}

const read = (sheets: Record<string, Table>) =>
	readSheetFile(fakeXlsx(sheets).xlsx, new Uint8Array(), { schema, settings })

describe("readSheetFile", () => {
	it("reads a template by its key row, numbers and dates as Excel keeps them", () => {
		const file = read({
			Ürünler: [
				["code", "price", "until", "active", "unit", "account"],
				["Ürün Kodu", "Fiyat", "Geçerlilik", "Aktif", "Birim", "Hesap"],
				["A-1", 1234.5, 46371, "Evet", "adet", "150.01"],
				[null, null, null, null, null, null],
				[42, 0.1 + 0.2, null, true, null, null],
				["", " ", null, null, null, null]
			]
		})

		expect(file).toEqual({
			rows: [
				{
					values: {
						code: "A-1",
						price: "1234.5",
						until: "2026-12-15",
						active: true,
						unit: "PCS",
						account: "150.01"
					}
				},
				// A blank row keeps its place, so the rows after it keep their numbers.
				{ values: {} },
				{ values: { code: "42", price: "0.3", active: true } }
			],
			ignored: [],
			missing: []
		})
	})

	it("reads any other file by its headers, and says what it left out and what it lacks", () => {
		const file = read({
			Notlar: [["bir şey"], ["x"]],
			Liste: [
				["ürün kodu", "Not", "Fiyat"],
				["A-1", "?", "12,50"]
			]
		})

		expect(file?.rows).toEqual([{ values: { code: "A-1", price: "12.5" } }])
		expect(file?.ignored).toEqual(["Not"])
		expect(file?.missing).toEqual(["until", "active", "unit", "account"])
	})

	it("counts a field nobody types into neither among the headers it does not know nor the ones it lacks", () => {
		const shown = ModuleSchema.from({
			module: "staff",
			schemaVersion: 1,
			fields: [
				{ key: "name", type: "string", label: "Ad" },
				{ key: "code", type: "string", label: "Kod", editable: false },
				{ key: "twice", type: "string", label: "İki kez", formula: "[name] & [name]" },
				{ key: "note", type: "string", label: "Not" }
			]
		})
		const { xlsx } = fakeXlsx({
			Liste: [
				["Ad", "Kod", "İki kez", "Renk"],
				["Ada", "108", "AdaAda", "mavi"]
			]
		})

		expect(readSheetFile(xlsx, new Uint8Array(), { schema: shown, settings })).toEqual({
			rows: [{ values: { name: "Ada" } }],
			ignored: ["Renk"],
			missing: ["note"]
		})
	})

	it("keeps what it cannot read as it was written, for the sheet to mark", () => {
		const file = read({
			Liste: [
				["Ürün Kodu", "Fiyat", "Birim"],
				["A-1", "çok", "KOLİ"]
			]
		})
		const store = new RowStore({ rows: file?.rows ?? [] })

		expect(file?.rows).toEqual([{ values: { code: "A-1", price: "çok", unit: "KOLİ" } }])
		expect(new SheetValidator(schema, store, settings).issues().map(issue => issue.code)).toEqual([
			"not_a_number",
			"not_an_option"
		])
	})

	it("reads 5,000 rows of 36 columns in well under the second and a half a person would notice", () => {
		const wide = ModuleSchema.from({
			module: "wide",
			schemaVersion: 1,
			fields: Array.from({ length: 36 }, (_, index) => ({
				key: `f${index}`,
				type: index % 3 === 0 ? "string" : "decimal",
				label: `Alan ${index}`
			}))
		})
		const table: Table = [
			wide.fields.map(field => field.key),
			wide.fields.map(field => field.label),
			...Array.from({ length: 5000 }, (_, row) =>
				wide.fields.map((field, index) => (field.type === "string" ? `metin ${row}` : (row * index) / 7))
			)
		]
		const { xlsx } = fakeXlsx({ Geniş: table })
		const began = Date.now()
		const file = readSheetFile(xlsx, new Uint8Array(), { schema: wide, settings })

		expect(file?.rows).toHaveLength(5000)
		// It took four times this while each number made a formatter of its own.
		expect(Date.now() - began).toBeLessThan(1500)
	})

	it("is null when no sheet names a single field", () => {
		expect(read({ Liste: [["bir", "iki"]], Boş: [] })).toBeNull()
	})
})

describe("writeSheetFile", () => {
	const rows = [
		{ rowId: "a", values: { code: "00123", price: "1234.5", until: "2026-12-15", active: true, unit: "PCS" } },
		{ rowId: "b", values: {} },
		{ rowId: "c", values: { code: "C-3", price: "çok", account: { id: 7, label: "150.01" } } },
		{ rowId: "d", values: {} }
	]

	it("writes the template's layout: keys hidden, labels, then the rows up to the last that holds anything", () => {
		const { xlsx, written } = fakeXlsx()

		writeSheetFile(xlsx, { schema, settings, store: new RowStore({ rows }) })

		expect(written[0]?.name).toBe("Ürünler  2026")
		expect(written[0]?.hidden).toEqual([{ hidden: true }])
		expect(written[0]?.rows).toEqual([
			["code", "price", "until", "active", "unit", "account"],
			["Ürün Kodu", "Fiyat", "Geçerlilik", "Aktif", "Birim", "Hesap"],
			[
				{ t: "s", v: "00123", z: "@" },
				{ t: "n", v: 1234.5 },
				{ t: "n", v: 46371, z: "dd.mm.yyyy" },
				{ t: "s", v: "Evet", z: "@" },
				{ t: "s", v: "ADET", z: "@" },
				null
			],
			[],
			[
				{ t: "s", v: "C-3", z: "@" },
				{ t: "s", v: "çok", z: "@" },
				null,
				null,
				null,
				{ t: "s", v: "150.01", z: "@" }
			]
		])
	})

	it("writes the rows asked for, the others left blank so each keeps its number", () => {
		const { xlsx, written } = fakeXlsx()

		writeSheetFile(xlsx, { schema, settings, store: new RowStore({ rows }), rowIds: ["c"], title: "Değişen" })

		expect(written[0]?.name).toBe("Değişen")
		expect(written[0]?.rows.slice(2)).toEqual([[], [], expect.arrayContaining([{ t: "s", v: "C-3", z: "@" }])])
	})

	it("says in a hidden sheet which cells were changed, and what the user saw there", () => {
		const { xlsx, written, books } = fakeXlsx()
		const store = new RowStore({ rows })
		const changes = new SheetChanges({ schema, store })

		store.setCell("a", "price", "1300")
		store.setCell("a", "until", null)
		store.setCell("c", "unit", "PCS")
		store.setCell("c", "account", { id: 8, label: "150.02" })
		store.insertRows(4, [{ rowId: "new", values: { code: "N-1" } }])
		writeSheetFile(xlsx, { schema, settings, store, patches: changes.patches() })

		expect(written.map(sheet => sheet.name)).toEqual(["Ürünler  2026", SEEN_SHEET])
		expect(written[1]?.rows).toEqual([
			["row", "rowId", "field", "seen"],
			[3, "a", "price", { t: "n", v: 1234.5 }],
			[3, "a", "until", { t: "n", v: 46371, z: "dd.mm.yyyy" }],
			[5, "c", "unit", null],
			[5, "c", "account", { t: "s", v: "150.01", z: "@" }]
		])
		expect(books[0]).toEqual({ Workbook: { Sheets: [{}, { Hidden: 1 }] } })
	})

	it("leaves out what was seen of a row the file does not hold", () => {
		const { xlsx, written } = fakeXlsx()
		const store = new RowStore({ rows })
		const changes = new SheetChanges({ schema, store })

		store.setCell("a", "price", "1")
		store.setCell("c", "price", "2")
		writeSheetFile(xlsx, { schema, settings, store, rowIds: ["c"], patches: changes.patches() })

		expect(written[1]?.rows.slice(1)).toEqual([[5, "c", "price", { t: "s", v: "çok", z: "@" }]])
	})
})

describe("maxDecimals", () => {
	const limited = ModuleSchema.from({
		module: "m",
		schemaVersion: 1,
		fields: [{ key: "n", type: "decimal", label: "N", decimals: 2, rules: [{ rule: "maxDecimals", value: 3 }] }]
	})

	it("refuses more digits after the point than it says, whatever the field shows", () => {
		const codes = ["1.234", "1.2340", "1.2345", "12"].map(n => {
			const store = new RowStore({ rows: [{ values: { n } }] })

			return new SheetValidator(limited, store, settings).issues().map(issue => issue.code)
		})

		expect(codes).toEqual([[], [], ["max_decimals"], []])
	})

	it("is a whole number, on a field of numbers", () => {
		const bad = (type: string, value: unknown) => () =>
			ModuleSchema.from({
				module: "m",
				schemaVersion: 1,
				fields: [{ key: "n", type, label: "N", rules: [{ rule: "maxDecimals", value }] }]
			})

		expect(bad("decimal", 1.5)).toThrow("whole number of digits")
		expect(bad("string", 2)).toThrow("does not apply")
	})
})

describe("LookupResolver.matchRows", () => {
	it("puts records in place of names, asking for each name once, so many at a time", async () => {
		const asked: string[][] = []
		const adapters: LookupAdapters = {
			search: async () => ({ items: [] }),
			resolve: async ({ labels }) => {
				asked.push([...labels])

				return {
					matches: labels.map(label => ({
						label,
						items: label === "?" ? [] : [{ id: `id-${label}`, label }]
					}))
				}
			}
		}
		const resolver = new LookupResolver({ schema, store: new RowStore(), adapters, batchSize: 2 })
		const rows = ["150", "151", "150", "152", "?"].map(account => ({ values: { code: "x", account } }))

		expect((await resolver.matchRows(rows)).map(row => row.values?.account)).toEqual([
			{ id: "id-150", label: "150" },
			{ id: "id-151", label: "151" },
			{ id: "id-150", label: "150" },
			{ id: "id-152", label: "152" },
			"?"
		])
		expect(asked).toEqual([
			["150", "151"],
			["152", "?"]
		])
	})
})
