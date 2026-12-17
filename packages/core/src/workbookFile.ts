import type { RowPatch } from "./changes.js"
import type { RowId, RowInit, RowStore } from "./rows.js"
import type { FieldSchema, ModuleSchema } from "./schema.js"
import { importTable } from "./table.js"
import { isBlankRow } from "./validation.js"
import type { CellValue } from "./value.js"
import { formatCell } from "./values/format.js"
import { isFieldValue, readInput } from "./values/read.js"
import type { ValueSettings } from "./values/settings.js"

/**
 * Excel files, read into rows and written from them, through SheetJS.
 *
 * The application passes SheetJS in (`import * as XLSX from "xlsx"`), so the package depends on
 * nothing and the application chooses its version, and whether it is loaded at all before a file
 * is opened. Nothing here touches the page: both work in a web worker, where a large file is read
 * without holding the page up.
 *
 * The layout written is that of nouxwell/tabula's templates, which its importer reads back: the
 * fields' keys in a hidden first row, their labels in the second, the values from the third.
 */

/** What of SheetJS is used. Its own module fits it as it is. */
export interface XlsxModule {
	read(data: unknown, options?: Record<string, unknown>): XlsxBook
	write(book: never, options: Record<string, unknown>): unknown
	readonly utils: {
		sheet_to_json(sheet: never, options?: Record<string, unknown>): unknown[]
		aoa_to_sheet(rows: never, options?: Record<string, unknown>): object
		book_new(): object
		book_append_sheet(book: never, sheet: never, name?: string): unknown
	}
}

export interface XlsxBook {
	readonly SheetNames: string[]
	readonly Sheets: Record<string, unknown>
}

/** The row a written file's values start on, counted from 1: past the keys and the labels. */
export const SHEET_FILE_FIRST_ROW = 3

/** The hidden sheet `patches` are written to: see `SheetFileWriteOptions`. */
export const SEEN_SHEET = "tabula.seen"

export interface SheetFileOptions {
	readonly schema: ModuleSchema
	readonly settings: ValueSettings
}

/** A file's rows. Plain data, so a worker can hand it to the page as it is. */
export interface SheetFile {
	/** For a `RowStore`, the file's rows in order; a blank one among them keeps its place. */
	readonly rows: RowInit[]
	/** Headers no field has: their columns were left out. One of a field nobody types into is not among them. */
	readonly ignored: readonly string[]
	/** The keys of the fields typed into that the file has no column for: they came in empty. */
	readonly missing: readonly string[]
}

type SourceCell = string | number | boolean | null | undefined

const NUMERIC: ReadonlySet<string> = new Set(["integer", "decimal", "quantity", "money", "percent"])
const EPOCH = Date.UTC(1899, 11, 30)
const DAY = 86_400_000

/*
 * For the numbers JavaScript writes with an exponent. One for them all: making one for each number,
 * as `toLocaleString` does, took two thirds of the time a file of 5,000 rows opened in.
 */
const PLAIN_NUMBER = new Intl.NumberFormat("en-US", { useGrouping: false, maximumFractionDigits: 20 })

function blank(cell: SourceCell): boolean {
	return cell === null || cell === undefined || (typeof cell === "string" && cell.trim() === "")
}

/** A number as a person would write it: at the fifteen digits Excel keeps, with no exponent. */
function plainNumber(value: number): string {
	const kept = Number(value.toPrecision(15))
	const text = String(kept)

	return text.includes("e") ? PLAIN_NUMBER.format(kept) : text
}

function readCell(field: FieldSchema, cell: string | number | boolean, settings: ValueSettings): CellValue {
	if (typeof cell !== "number") {
		return readInput(
			field,
			typeof cell === "boolean" ? (cell ? settings.trueWord : settings.falseWord) : cell,
			settings
		).value
	}

	if (field.type === "date" || field.type === "datetime") {
		const time = new Date(EPOCH + Math.round(cell * DAY))

		if (!Number.isNaN(time.getTime())) {
			return time.toISOString().slice(0, field.type === "date" ? 10 : 19)
		}
	}

	const text = plainNumber(cell)

	// Already as the sheet keeps a number: only what may not fit the field is read as typed text is.
	if (NUMERIC.has(field.type) && (field.type !== "integer" || Number.isInteger(cell))) {
		return text
	}

	return readInput(field, NUMERIC.has(field.type) ? text.replace(".", settings.decimalSeparator) : text, settings)
		.value
}

/** A row as its cells would stand in an Excel file, by field key: numbers, and the words of the rest. */
export interface CellRow {
	readonly rowId?: RowId
	readonly cells: Readonly<Record<string, string | number | boolean | null | undefined>>
}

/**
 * Rows for a `RowStore` from a backend that gives them as it writes them to an Excel file: an option
 * and a record by its words, yes or no as a word or a boolean, a number as one. Read as
 * `readSheetFile` reads them, so that a sheet opened from the backend is the one its file would open.
 */
export function readCellRows(rows: readonly CellRow[], { schema, settings }: SheetFileOptions): RowInit[] {
	const fields = schema.fields.map(field => ({ field, known: new Map<SourceCell, CellValue>() }))

	return rows.map(({ rowId, cells }) => {
		const values: Record<string, CellValue> = {}

		for (const { field, known } of fields) {
			const cell = cells[field.key]

			if (cell === null || cell === undefined || blank(cell)) {
				continue
			}

			let value = known.get(cell)

			if (value === undefined) {
				value = readCell(field, cell, settings)
				known.set(cell, value)
			}

			values[field.key] = value
		}

		return rowId === undefined ? { values } : { rowId, values }
	})
}

/** The sheet's rows, when its first row names any of the fields, by key or by label. */
function readSheet(
	table: readonly (readonly SourceCell[])[],
	{ schema, settings }: SheetFileOptions
): (SheetFile & { readonly matched: number }) | null {
	const first = table[0] ?? []
	const named = first.filter(cell => !blank(cell))

	if (named.length === 0) {
		return null
	}

	const keys = new Set(schema.fields.map(field => field.key))
	// As nouxwell/tabula tells a key row: every cell in it that holds something is a key.
	const keyRow = named.every(cell => keys.has(String(cell).trim()))
	const { columns } = importTable([first.map(cell => (blank(cell) ? "" : String(cell)))], { schema, settings })
	const at = new Map(
		columns.flatMap(column => (column.field === null ? [] : [[column.field, column.index] as const]))
	)
	const found = schema.fields.flatMap(field => {
		const index = at.get(field.key)

		// What a column holds repeats, such as a unit or a yes: each different text is read once.
		return index === undefined ? [] : [{ field, index, known: new Map<SourceCell, CellValue>() }]
	})
	const rows: RowInit[] = []
	let filled = 0

	for (const source of table.slice(keyRow ? SHEET_FILE_FIRST_ROW - 1 : 1)) {
		const values: Record<string, CellValue> = {}

		for (const { field, index, known } of found) {
			const cell = source[index]

			if (cell === null || cell === undefined || blank(cell)) {
				continue
			}

			let value = known.get(cell)

			if (value === undefined) {
				value = readCell(field, cell, settings)
				known.set(cell, value)
			}

			values[field.key] = value
		}

		rows.push({ values })

		if (source.some(cell => !blank(cell))) {
			filled = rows.length
		}
	}

	return {
		rows: rows.slice(0, filled),
		ignored: columns
			.filter(column => column.field === null && column.status !== "read_only" && column.header.trim() !== "")
			.map(column => column.header),
		missing: schema.fields.filter(field => field.editable && !at.has(field.key)).map(field => field.key),
		matched: found.length
	}
}

/**
 * The rows of an Excel file: of the sheet whose headers name the most fields. A template filled in
 * or an export of nouxwell/tabula is told by its key row; any other file by its first row's headers,
 * the fields' labels or keys in any case. Null when no sheet names a single field.
 */
export function readSheetFile(
	xlsx: XlsxModule,
	data: ArrayBuffer | Uint8Array,
	options: SheetFileOptions
): SheetFile | null {
	const book = xlsx.read(data, { type: "array", dense: true, cellHTML: false, cellText: false, cellFormula: false })
	let best: (SheetFile & { readonly matched: number }) | null = null

	for (const name of book.SheetNames) {
		const sheet = book.Sheets[name]
		const table = sheet
			? (xlsx.utils.sheet_to_json(sheet as never, {
					header: 1,
					raw: true,
					defval: null,
					blankrows: true
				}) as SourceCell[][])
			: []
		const read = readSheet(table, options)

		if (read && read.matched > (best?.matched ?? 0)) {
			best = read
		}
	}

	return best && { rows: best.rows, ignored: best.ignored, missing: best.missing }
}

export interface SheetFileWriteOptions extends SheetFileOptions {
	readonly store: RowStore
	/**
	 * The rows to write, such as the ones changed. The others stay in the file as blank rows, which an
	 * import passes over, so that a row keeps its number: an error the import reports on row 12 is the
	 * sheet's row 10. Left out, every row is written.
	 */
	readonly rowIds?: Iterable<RowId>
	/** The sheet's name in the file; the schema's title by default. */
	readonly title?: string
	/**
	 * What of the rows the user changed, from `SheetChanges.patches()`, for an import that looks before it
	 * writes. The file's rows are whole, and an import of them writes over what someone else changed
	 * beside them. With these a second, hidden sheet, `SEEN_SHEET`, says under its headers `row`, `rowId`,
	 * `field` and `seen` which cells the user changed and what they saw there, as its cell in the file
	 * would hold it: the import leaves the others as the backend has them, and tells whether one of
	 * these holds something else by now. A row added has no line.
	 */
	readonly patches?: Iterable<RowPatch>
}

function writeCell(field: FieldSchema, value: CellValue, settings: ValueSettings): object | null {
	if (value === null || value === "") {
		return null
	}

	if (isFieldValue(field, value)) {
		if (NUMERIC.has(field.type)) {
			return { t: "n", v: Number(value) }
		}

		if (field.type === "date" || field.type === "datetime") {
			const time = Date.parse(field.type === "date" ? `${String(value)}T00:00:00Z` : `${String(value)}Z`)

			if (!Number.isNaN(time)) {
				return { t: "n", v: (time - EPOCH) / DAY, z: field.type === "date" ? "dd.mm.yyyy" : "dd.mm.yyyy hh:mm" }
			}
		}
	}

	// As text even when it looks like a number: "00123" is a code, and Excel would drop its zeros.
	return { t: "s", v: formatCell(field, value, settings), z: "@" }
}

/**
 * The sheet as an Excel file in the layout of nouxwell/tabula's templates: what `readSheetFile` and
 * that library's importer read back. Options and yes or no go as their words, a record by its label,
 * dates as Excel's dates, and what could not be read as it was typed, for the importer to refuse.
 */
export function writeSheetFile(xlsx: XlsxModule, options: SheetFileWriteOptions): Uint8Array {
	const { schema, settings, store } = options
	const wanted = options.rowIds === undefined ? null : new Set(options.rowIds)
	const rows: (object | null)[][] = []
	/** Where each row written stands in the file. */
	const at = new Map<RowId, number>()
	let filled = 0

	for (const rowId of store.rowIds()) {
		const written = (wanted === null || wanted.has(rowId)) && !isBlankRow(schema, key => store.get(rowId, key))

		rows.push(written ? schema.fields.map(field => writeCell(field, store.get(rowId, field.key), settings)) : [])

		if (written) {
			filled = rows.length
			at.set(rowId, SHEET_FILE_FIRST_ROW - 1 + filled)
		}
	}

	const sheet = xlsx.utils.aoa_to_sheet([
		schema.fields.map(field => field.key),
		schema.fields.map(field => field.label),
		...rows.slice(0, filled)
	] as never) as Record<string, unknown>

	sheet["!rows"] = [{ hidden: true }]
	sheet["!cols"] = schema.fields.map(field => ({ wch: Math.max(12, field.label.length + 2) }))

	const book = xlsx.utils.book_new()
	// What Excel allows in a sheet's name, and as much of it as it keeps.
	const name = (options.title ?? schema.title ?? "")
		.replace(/[\\/?*[\]:]/g, " ")
		.trim()
		.slice(0, 31)
		.trim()

	xlsx.utils.book_append_sheet(book as never, sheet as never, name || "Sheet1")

	if (options.patches) {
		const seen = [...options.patches].flatMap(({ rowId, was }) =>
			at.has(rowId)
				? Object.entries(was).map(([key, value]) => [
						at.get(rowId),
						rowId,
						key,
						writeCell(schema.field(key), value, settings)
					])
				: []
		)

		xlsx.utils.book_append_sheet(
			book as never,
			xlsx.utils.aoa_to_sheet([["row", "rowId", "field", "seen"], ...seen] as never) as never,
			SEEN_SHEET
		)
		// SheetJS hides a sheet by the book's own list of them.
		Object.assign(book, { Workbook: { Sheets: [{}, { Hidden: 1 }] } })
	}

	return new Uint8Array(
		xlsx.write(book as never, { bookType: "xlsx", type: "array", compression: true }) as ArrayBuffer
	)
}
