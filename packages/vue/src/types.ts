import type {
	CellSummary,
	FieldSchema,
	FormulaPart,
	ModuleSchema,
	RowId,
	RowStore,
	RowView,
	ValueSettings
} from "@nouxwell/tabula-core"

/**
 * The colours the grid draws with. `auto` follows the viewer's system setting; an application with
 * its own light and dark switch passes `light` or `dark` instead.
 */
export type GridTheme = "light" | "dark" | "auto"

/** The grid's active cell, as a formula bar shows it (`TabulaGrid`'s `cell`). */
export interface ActiveCell {
	readonly rowId: RowId
	readonly field: FieldSchema
	/** "D9": the column's letters as the columns stand on screen, and the row's number in the sheet. */
	readonly address: string
	/** What an editor opens with: the value, every digit kept. */
	readonly text: string
	/** Whether it can be typed into now: an editable column, in a row no run has locked. */
	readonly editable: boolean
	/** The record its row's lookup holds, by its label, when that record fills this cell; else null. */
	readonly filledFrom: string | null
	/** A column worked out by a formula: the formula in pieces, its fields written with their labels. */
	readonly formula: readonly FormulaPart[] | null
	/**
	 * The fields the formula reads, each once, in the order it reads them. The grid colours each
	 * one's column with the colour of its place, and a formula bar colours it the same.
	 */
	readonly references: readonly string[]
}

/**
 * Where the user is in the sheet (`TabulaGrid`'s `position()`): the active cell, by its row's id
 * and its field, and how far the sheet is scrolled. Given back to `restorePosition()`, such as by a
 * grid made again over the same rows, it puts the user where they were.
 */
export interface GridPosition {
	readonly rowId: RowId | null
	readonly field: string | null
	readonly top: number
	readonly left: number
}

/** A sheet's tab (`TabulaSheetTabs`): what it is called, and what its badge says. */
export interface SheetTab {
	readonly id: string
	readonly name: string
	/** Errors standing in the sheet, counted on its tab. */
	readonly errors?: number
	/** The sheet went through to the backend: a tick on its tab. */
	readonly done?: boolean
	/** The sheet holds changes not yet applied: a small dot before its name. */
	readonly changed?: boolean
}

/** A way to add a sheet, offered when + is pressed: `add` is emitted with its key. */
export interface SheetAddOption {
	readonly key: string
	readonly label: string
	/** A line under the label: what the new sheet holds. */
	readonly description?: string
}

/** An item the host adds to the menu a right click opens on a cell or a row's number. */
/** How far the rest of a sheet's rows has come: `arriving` on `TabulaWorkspace` and `TabulaGrid`. */
export interface ArrivingRows {
	/** Rows here already. */
	readonly done: number
	readonly total: number
	/** They stopped coming, such as when the network went: what is here stays, and the rest can be asked for again. */
	readonly failed?: boolean
	/** The rows are all here from before, such as a draft's: what comes is how the backend holds them now. */
	readonly refreshing?: boolean
}

export interface GridMenuItem {
	/** What `menu` is emitted with when it is chosen. */
	readonly key: string
	readonly label: string
	/** The keys that do the same, shown beside it, such as "Ctrl+D". */
	readonly shortcut?: string
	readonly disabled?: boolean
	/** Items opened beside this one; choosing one of them emits its own key. */
	readonly children?: readonly GridMenuItem[]
	/**
	 * Among an item's `children` only: `heading` is a small title over the items after it, such as
	 * "Yuvarla" over its ways; `line` a rule between them. Neither is chosen.
	 */
	readonly kind?: "item" | "heading" | "line"
	/** Drawn in the error colour: an item that takes something away. */
	readonly danger?: boolean
}

/** The cells selected, as a status bar shows them (`TabulaGrid`'s `selected`). */
export interface SelectedCells extends CellSummary {
	/** "D9:D11", or "D9" for one cell. */
	readonly address: string
	readonly rows: number
	readonly columns: number
	/** The first numeric column in the selection: the sum and average are written as it writes a number. */
	readonly field: FieldSchema | null
}

/** A sheet as `TabulaFind` looks through it; a `GridSheet` is one. */
export interface FindSheet {
	readonly store: RowStore
	readonly schema: ModuleSchema
	readonly view: RowView
	readonly settings: ValueSettings
}

/** The sheets a find in all of them looks through (`TabulaFind`'s `workbook`). */
export interface FindWorkbook {
	/** The sheet drawn now. */
	readonly active: string
	readonly sheets: readonly { readonly id: string }[]
	/** A sheet by its id, opened first when it is not; null when it cannot be. */
	sheet(id: string): Promise<FindSheet | null>
	/** Draws a sheet: the application opens its tab. */
	open(id: string): void
}

/** Where a column's values are picked from (`TabulaGrid`'s `sources`), such as a chart of accounts. */
export interface ColumnSource {
	readonly label: string
	/** How many records there are, when the application knows. */
	readonly count?: number
}

/** The key of a cell in `TabulaGrid`'s `preview`. */
export function previewKey(rowId: RowId, field: string): string {
	return `${rowId}|${field}`
}

/** A group of `TabulaToolbar`'s tools. */
export type ToolName =
	| "history"
	| "marks"
	| "align"
	| "decimals"
	| "bulk"
	| "find"
	| "columns"
	| "view"
	| "rows"
	/** The keyboard's shortcuts, listed. */
	| "help"
	/** A button that emits `download`: the application writes the file. Not among the default ones. */
	| "download"
