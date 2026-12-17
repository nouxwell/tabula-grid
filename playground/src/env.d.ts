import type {
	Adjustment,
	CellMarks,
	SharedMarks,
	ColumnFormats,
	ColumnLayout,
	DraftSaver,
	FormulaEngine,
	LookupResolver,
	ModuleSchema,
	RowStore,
	RowValues,
	RowView,
	Selection,
	SheetChanges,
	SheetSession,
	SheetValidator,
	UndoHistory
} from "@nouxwell/tabula-core"
import type { GridPosition, GridSheet } from "@nouxwell/tabula-vue"
import type { FakeBackend } from "./backend"

/** What the playground puts on the page for the browser tests to read. */
export interface PlaygroundHandle {
	readonly schema: ModuleSchema
	readonly store: RowStore
	readonly selection: Selection
	readonly validator: SheetValidator
	readonly history: UndoHistory
	readonly session: SheetSession
	readonly backend: FakeBackend
	/** Null while a stored draft waits to be reviewed. */
	readonly saver: DraftSaver | null
	readonly lookups: LookupResolver
	readonly formulas: FormulaEngine
	readonly view: RowView
	readonly changes: SheetChanges
	/** The grid's `adjustSelection`: how many cells it changed. */
	readonly adjust: (adjustment: Adjustment) => number
	/** The grid's `position()` and `restorePosition()`. */
	readonly position: () => GridPosition | null
	readonly restorePosition: (position: GridPosition) => void
	readonly widths: () => Readonly<Record<string, number>>
	readonly columns: () => ColumnLayout
	/** With `?format=1`: the marks the user puts on cells. */
	readonly marks: CellMarks | null
	/** The grid's `selectionMarks`: what the cells selected have in common, as a toolbar shows it. */
	readonly selectionMarks: () => SharedMarks | null
	readonly setColumns: (layout: ColumnLayout) => void
	/** The grid's `defaultFormats`: a template's formats, under the user's own. */
	readonly setDefaultFormats: (formats: ColumnFormats | undefined) => void
}

/** What `?workspace=1` puts on the page. */
export interface WorkspaceHandle {
	readonly sheet: () => GridSheet | null
	readonly notices: () => readonly string[]
	readonly downloads: () => number
	/** How often the rest of the rows was asked for again. */
	readonly resumed: () => number
	/** Puts the next page of `&coming` rows in. */
	readonly more: (count: number) => Promise<void>
	readonly stopComing: (refreshing?: boolean) => void
	/** Someone else gives the first `count` rows another price, or `values`, and the sheet is told of it. */
	readonly someoneElse: (count: number, values?: RowValues) => Promise<void>
	readonly asked: { readonly search: string[]; readonly resolve: number[]; readonly check: number[] }
}

declare global {
	interface Window {
		__playground?: PlaygroundHandle
		__workspace?: WorkspaceHandle
	}
}
