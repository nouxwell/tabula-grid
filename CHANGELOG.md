# Changelog

Notable changes, newest first. Versions follow [semantic versioning](https://semver.org/); while
the packages are below 1.0 a **minor** bump is where a breaking change lands.

The three packages are versioned together.

## [Unreleased]

## [0.10.0] — 2026-12-17

A whole sheet in one component, and Excel files read and written in the browser. Found while trying
the packages in a CRM's import screen. The packages add; nothing that worked changes, but for how the
keys, the scroll bars and a column selected by its header behave, under Fixed.

### Added

- **`TabulaWorkspace`**: the tools, the formula bar, find and replace, the grid, its issues, tabs and
  the status bar in one component, over the sheet **`createGridSheet`** makes from a schema and rows.
  `openGridSheet` matches the rows' names to records first. The sheet keeps counts for a page to
  show, among them the changed rows that have an error; `rowsToSend()` gives the rows changed, and
  `snapshot()` what to make it again from.
- **A sheet over records the backend has.** `readCellRows` reads rows given as their Excel cells would
  hold them, as `readSheetFile` reads a file. `sheet.refresh(rows)` takes in what others changed
  since: cells the user left alone get their new value, and those both changed are told apart as
  clashes (`SheetChanges.refresh`, `CellClash`), found again until `settle`. `fixed-rows` on
  `TabulaWorkspace` and `TabulaGrid` adds no rows, whether by a menu, a key or a paste.
- **A long list opens with its first rows.** `sheet.load(rows)` puts the rest of a sheet's own rows under
  the others as they come: none of them is a change, nor a step to undo (`SheetChanges.load`,
  `LOAD_ORIGIN`), and typing goes on meanwhile. `arriving`, `{ done, total }`, on `TabulaWorkspace` and
  `TabulaGrid` says how far they have come, and holds back what needs every row: sorting, filtering,
  find, and whatever goes down to the last row, such as a column filled, cleared or copied. A column
  selected meanwhile takes in the rows that come. With `failed` it offers to ask for the rest again,
  which emits `resume`.
- **Many rows at once.** The row after the last has a number and a "satır ekle" button beside its
  words: 50 to begin with, at most 5,000 at a time, undone in one step. `addRows(n)` on the grid does
  the same.
- **`TabulaToolbar`**: undo, bold, italic, text and fill colours, alignment, decimals, percentages and
  amounts and rounding over the cells selected, find, columns shown and pinned, zoom, a totals row,
  and which rows are shown. It needs no other component library. Until now each application built its
  own, as the example does.
- **Excel files in the browser**: `readSheetFile` and `writeSheetFile` in the core, through the
  application's own SheetJS, in the layout of nouxwell/tabula's templates. They work in a web worker.
- **An arrow on the cells picked from a list**, options and lookups: a press opens the list, and a
  lookup's shows its first records before anything is typed. Alt+Down opens a lookup's list too.
- **Into a column's empty cells**: `fillBlanks()` and `columnBlanks()` on the grid, an item under
  Doldur in its menu, and an offer in the workspace when a required column has more of them.
- **`maxDecimals`**, a rule for number fields: more digits after the point than it says is an issue
  (`max_decimals`), not a silent rounding on screen. `decimals` still only says how many are shown.
  nouxwell/tabula does not write this rule yet.
- **A list opened on a cell is a window of its own**: a box to search in with its own ×, a tick by what
  the cell holds, the next records as it is scrolled (`offset` in a lookup's search), and a button
  that empties the cell. The cell keeps its value until an entry is picked, and what was typed to
  find one is never written. Few options show no box until something is typed. Typing straight into a
  cell lists what fits under it, as before.
- **`TabulaColumnFill`** fills a column from another, with one value, counting on, or with a formula,
  into its empty cells, the rows shown or those selected, shown in place before it is written
  (the grid's `preview`). `planColumnFill` in the core. A formula typed into one cell is offered to the
  rest of its column in the workspace (the grid's `entered`).
- **`TabulaChanges`**, the list of what changed with old and new values, each put back with a press;
  "Eski değere dön" in the grid's right-click menu. `SheetChanges` gives `cells()`, `original()`,
  `restore()`, and `accept()` for rows an import took while others wait.
- **Only what changed is sent, and looked at once more before it is written.** `SheetChanges.patches(rowIds)`
  gives the cells changed alone, each with what the user saw in it. `patchClashes` tells a backend which of
  them someone else changed in between, right before it writes. A row sent whole, checked when the user
  opened the review, wrote over both what others changed while they read and cells they never touched.
- **The Excel file can carry the same.** With `patches`, `writeSheetFile` adds a hidden sheet, `SEEN_SHEET`,
  of the cells changed and what the user saw in each: an importer that reads whole rows leaves the rest alone.
- The blank rows `createGridSheet` starts a sheet with hold the schema's defaults, as rows added later do.
- A date typed or pasted with points, as Excel writes it in many languages, is read where the sheet writes
  hyphens or slashes.
- **`TabulaClashes`**: which value stays, when someone else changed the cells the user did. The system's and
  the user's stand side by side under the row's name, the one that stays marked; a press takes the other,
  there and back, and either side is taken for all of them at once, for a thousand as for two. The changes
  nobody else made are under a line at the end. It asks in the colour of a warning: nothing is lost.
- **`TabulaChanges` moves rather than jumps.** Between all the lines and a column's, the mark
  of the button pressed slides to the next, lines that come rise into place one after another, and
  those that go fade while the rest close up; so does a line put back. Its box has a magnifier, widens while
  it is typed in, and marks what it found in the lines. What puts them all back is a button of its own,
  which slides in when there is something for it. Nothing moves for who asked for reduced motion.
- However many columns changed, their buttons stay in one line: as many as there is room for, and the rest
  under "+25 sütun", in a list that is searched. A long text is cut at three lines, whole in its tooltip.
- **`TabulaFilters`**, the filters in use as a strip over the sheet, with how many rows they leave.
- **What others find, on the sheet**: `SheetIssues.report()` puts an import's errors beside the sheet's
  own, and `check` asks the backend about the values typed, many at a time (`CellChecks`).
  `rowsToSend(all, clean)` leaves the rows with an error behind.
- **Find and replace in every tab**, given the sheets (`TabulaFind`'s `workbook`, the workspace's
  `sheet-of`).
- **A × that clears every box to type in**: find, replace, the filter's, the tools'.
- `sources` marks the columns picked from a list of the application's, in their headers.
- The toolbar lists the keyboard's shortcuts (`help`), and can ask for the file (`download`).
- `LookupResolver.matchRows`, and `match` asks for 200 names at a time.
- `TabulaSheetTabs` takes `fixed`: tabs that are only opened, with no adding, renaming or moving.

### Fixed

- **A sheet's formulas are worked out in the ready-made workspace.** `createGridSheet` and `openGridSheet`
  left the schema's formula columns empty unless the application made a `FormulaEngine` over the store
  itself, and nothing said so. They do it now, in the rows opened, those that come later and as the user
  types. `functions` and `sheets` are the engine's own options; `sheet.formulas` is the engine.
- **A read-only column its record fills is filled when rows are opened too**, such as a department's code
  in an Excel file: it came in empty, though typing or pasting the name filled it
  (`LookupResolver.matchRows`). A value the row has, and a column that can be typed into, are left alone.
- **A column worked out from others is no change of the user's**, whether it is sent or not
  (`SheetChanges`), as its description says.
- **A row nobody typed into shows nothing in a worked-out column**, where it showed a zero.
- `readSheetFile` no longer lists read-only columns under `ignored` or `missing`.
- **The menus open at the pointer inside a dialog with a `backdrop-filter` or a `transform`.** Such an
  element holds fixed ones itself, and the right-click and tab menus stood off by the dialog's place.
- **A column selected by its header stays where it is when typing starts.** The sheet went to the last
  row, and what was typed into the first was out of sight.
- **Delete leaves the sheet where it is.** With a column selected by its header it went to the last row.
- **The notice of Ctrl+Enter goes once something else changes.** After Ctrl+Z its "Geri al" stayed, and
  took back another step.
- **A long list under a cell stays inside the grid**, and scrolls. When the sheet is scrolled it goes
  with its cell, and closes once the cell is out of sight rather than hang over the page.
- **`TabulaChanges` can be scrolled and searched.** Its list hid the browser's bar and drew none; it has
  one now, beside the rows. The header stands over the list instead of sticking inside it. A box finds
  a change by the row's name, `detail-field`, the column or either value, and what it finds is put
  back at once.
- **The sheet's scroll bars cover no cell.** They were drawn over the last row and column in sight;
  they are in strips of their own now, on the sides that scroll. Pressed beside its thumb, a strip
  turns a page.
- **Tab goes on to the row below from the last column**, and Shift+Tab back, where it left the grid.
  It leaves at the sheet's last cell. With `new-row`, Enter and Tab go on from a last row with
  something in it into a new one (`GROW_ORIGIN`), undone together with what was typed.
- **Selecting past the edge scrolls the sheet.** A drag stopped at the last row in sight. It goes on
  down, up, sideways or both at once while the pointer is at the sheet's edge or past it, the faster
  the further out: cells, row numbers, column headers and the fill handle alike. The wheel turned
  while the button is held selects on as well.
- **The help by a formula being typed moves with its cell** when the sheet is scrolled, and no longer
  flashes in the wrong place as it opens.
- **A paste shows where it began.** A wide block took the sheet to its far right end.
- **`TabulaIssues` draws its "only rows with issues" switch only when it is bound**, as it said.

## [0.9.1] — 2026-11-25

The toolbar shows the marks of the cells selected. The packages add; nothing that worked changes.

### Fixed

- **A toolbar shows what the cells selected already have.** Bold, italic and colours put on cells
  were kept, but nothing said so: the bold button looked the same on a bold cell, and pressing it
  again, to "choose it again", took bold off. The grid's new `selectionMarks` says what the cells
  selected have in common, kept up as the selection and the marks change, and the example's
  toolbar shows its bold and italic buttons pressed by it, ticks the colour in its colour menus,
  and draws the bar under the A and the bucket in the cells' colour (empty for none, grey when they
  differ), on a narrow screen's Biçim menu and a phone's tools as well.

### Added

- **`CellMarks.shared(cells)`** and the type `SharedMarks`: bold and italic when every cell is,
  a fill and a text colour when every cell has the same one, `"mixed"` when they differ.

## [0.9.0] — 2026-11-25

A formula typed into a cell with "=" (canvas items 195–206, designs AZ–BC), as in a spreadsheet:
worked out for the cell's row, its result written as a value. The packages add; nothing that
worked changes, but for text typed into a cell starting with "=", which is now a formula.

### Added

- **"=" in a cell.** `=[Mevcut fiyat] * 1,1`, or `=C * 1,1` by the column's letter, is worked out
  for the cell's row when Enter is pressed, and its result written as the cell's value: the
  formula is not kept, and the value is checked, sent and taken back with Ctrl+Z as any typed one.
  While it is typed the grid lists the fields after "[" or a letter and the functions on a letter,
  shows the call's arguments with the one being written in bold, colours the columns it reads,
  and shows the result over the cell; a click on a cell where a value is expected writes its
  column into the formula. A formula that gives no value writes nothing: the edit stays open with
  the reason ("#DIV/0! · sıfıra bölme", "Formül yarım kaldı"). Parentheses left open are closed.
  A record field, such as a lookup, takes no formula. `'=` writes the text as it is.
- **Ctrl+Enter** writes what was typed into every cell selected, a formula worked out for each
  one's row, as one step to undo. A cell it gives no value keeps its own, is marked, and is counted
  in a notice with "Göster" and "Geri al".
- **The formula bar** takes "=" the same way, its help under it; Ctrl+Enter there writes the cells
  selected. The grid exposes `entryFor`, `enterSelected` and `showEntry` for a bar of one's own.
- **On a touch screen** the formula's help sits over the keyboard, with 44px buttons for the
  number columns and the signs a phone keyboard hides.
- **Turkish numbers in a formula.** `parseFormula(text, { decimalSeparator: "," })` reads `1,1` as
  a number and only `;` between arguments, as a Turkish Excel; `formulaCaret` takes the same
  option. A cell's formula follows the sheet's `valueSettings`; a schema's and a template's stay
  as they are written. A formula that does not parse throws `FormulaSyntaxError`, with `at`.
- **`workOutCell(formula, options)`** works a formula out for one row and field, as the grid does
  for "=": the value to write, or why there is none (`invalid`, `unknown`, `error`, `unfit`). The
  grid's new `sheets` prop gives SHEET its sheets there.

## [0.8.0] — 2026-11-25

A value from another sheet (canvas items 183–191, designs AW–AY): a formula reads this row's
product in another tab of the workbook. The packages add; nothing that worked changes.

### Added

- **`SHEET("Mart"; [newPrice])`**, a built-in function: this row's record in the sheet named
  "Mart", by the field the application tells records apart by, and that sheet's field there. A
  third argument is what it gives when the record is not there; without one the cell is empty. A
  record the sheet holds twice is read from its first row. The application gives the sheets as
  `FormulaEngineOptions.sheets` (and to `applyFormulas`), a `FormulaSheets`: the key field and a
  `sheet(name)` that answers with `sheetRecords(rows, key)` or `undefined`.
  `FormulaEngine.refreshSheets()` works the formulas that read sheets out again, as one change.
- **`#REF!`**: a sheet SHEET names that the workbook has not. It is a warning that holds nothing
  back, and the grid says why ("adı geçen sayfa bu çalışma kitabında yok").
- **`formulaSheets`, `readsSheets`, `withSheetRenamed`, `sheetRecordKey`**: the sheets a formula
  names, whether it reads any, a formula with a tab's new name in its SHEET calls and nowhere else,
  and how a record is matched (a lookup by its id, anything else by its value). `FormulaPart`
  gains `sheet`: SHEET's first argument and the field read there are pieces of their own.
- **The grid shows where a value came from.** A column that reads another sheet has a sheet after
  its header's label, its tooltip naming the sheets; a cell's tooltip says "“Mart” sayfasından",
  with the host's words from the new `sheet-notes` prop. The formula bar draws the sheet's name
  as a chip, in the new `--tabula-sheet` colour, and the field read there is not coloured as one
  of this row's columns. `functionHelp` knows SHEET.
- **The example** gives each sheet the other tabs as last saved, by product; a cell's tooltip says
  when that tab was saved. Its formula field lists the tabs after `SHEET(`, with how many products
  each holds, and then the fields; the column's preview says in how many rows the product was
  found, and the rules drawer warns of a sheet the workbook lacks. Renaming a tab that the
  templates' formulas name asks whether they should follow it. A row check can read such a
  column as any other.

## [0.7.1] — 2026-11-25

The right-click menu grouped (canvas items 175–180, designs AU and AV): fourteen lines become
eight, the keys stay as they were.

### Changed

- **The cell's right-click menu is grouped.** Kes, Kopyala, Yapıştır and İçeriği temizle stay at
  once; Doldur, Satırlar and Süz ve sırala each open their items beside them, the host's items
  among them. Satırlar says how many rows the selection spans, on the group and in its items'
  words ("Üste 3 satır ekle", "3 satırı sil", drawn in red); Süz ve sırala names the value it
  filters by ("“TRY” olanları göster") and clears the column's filter. A group opens on the left
  when the window has no room on the right, and Enter goes into it as Right does. On a row's
  number the row items stay in the open. "Satırları sil" reads "Satırı sil" for one row.

### Added

- **`GridMenuItem`'s `kind` and `danger`**: among an item's children, `kind: "heading"` is a
  small title over the items after it and `kind: "line"` a rule between them, so a group goes no
  deeper than two; `danger` draws an item in the error colour. The example's Toplu düzenle holds
  Yüzde uygula, Tutar ekle and, under "Yuvarla", the ways to round.

## [0.7.0] — 2026-11-25

Every sheet at once (canvas items 163–172, designs AQ–AT): a workbook's sheets checked together,
looked over, and sent one after another. The packages add; nothing that worked changes.

### Added

- **`sharedRecords`** finds the records more than one sheet of a workbook holds a row of, by the
  field that names them (a lookup's id, or the value as the backend would read it), with the
  fields their rows hold differently: a product two price lists would send differently, the one
  sent last winning unseen.
- **`SheetSession.process({ leaveOut })`** sends the unfinished rows but those: they stay as they
  are for a later run, and an error on one of them holds nothing back.
- **A tab's `changed`**: `TabulaSheetTabs` draws a small dot, in the changed cells' colour, before
  the name of a sheet with changes not yet applied.
- **The example's "Tüm sayfaları uygula"**, from a second half of Değişiklikleri uygula (on a phone,
  Uygula's menu) while more than one sheet waits. It checks every sheet, the closed ones made from
  their drafts in the background; lists each with what it would send and its preview; holds back a
  sheet with an error and lets the rest go; asks which sheet's value goes for a product two sheets
  differ on, sending neither until told; then sends the sheets in tab order, one at a time, with a
  Durdur that waits for the sheet being sent. The result stays on each tab, and the rows with
  issues of every sheet download as one file with a Sayfa column.

## [0.6.0] — 2026-11-25

A new look (canvas items 138–160, designs AK–AP): colour only where it says something, the sheet
given more room, and a phone that shows the sheet edge to edge. The packages' default colours and
several parts change; an application that set its own `--tabula-*` colours keeps them.

### Changed

- **The default colours.** Neutral greys for the sheet, one green (`--tabula-accent` `#00a06c`)
  for the selection and the main action, one red (`--tabula-error` `#c4183c`), a dark orange for
  warnings, and a blue for changed cells; the dark theme is layered greys (`#16191e` cells,
  `#1a1e24` headers) with a lighter green and red. Lines are lighter, and on dark an issue's tint
  is stronger. To keep the earlier look, set `--tabula-accent: rgb(0 178 123)`,
  `--tabula-bg-alt: #fafbfc`, `--tabula-fg: #000000`, `--tabula-muted: #495465`,
  `--tabula-error: #ff0156`, `--tabula-warning: #ffb600` and `--tabula-info: #6267ff`.
- **Column letters share the header's row.** With `column-letters` the letter stands before the
  label, smaller and softer, and turns green in a selected column; the header no longer grows by a
  strip of letters, so the sheet shows a row more.
- **A read-only cell, and one its row's record filled, is a neutral grey.** The lavender tint and
  the dot in a filled cell are gone (and `--tabula-filled-mark` with them); a link after the label
  of a column a record fills, and the header's tooltip ("Ürün seçilince dolar"), say where it comes
  from. `--tabula-readonly-fg` is new.
- **The worst issue on a row colours its number.** The dot beside the number
  (`.tabula-grid-rh-mark`) is gone; the number carries `is-error`, `is-warning` or `is-stale`.
- **The totals row's choice is the row's own words** with a chevron, not a field.
- **The issues are a plain list.** Rows instead of cards, each pressed as a whole to go to its cell
  ("Hücreye git" is gone); arrows for the previous and the next issue ("Önceki sorun", "Sonraki
  sorun"); filters for all, the errors or the warnings, each with its count; and the issue-rows
  filter is a switch, "Yalnız sorunlu satırları göster".
- **The formula bar is a strip**: its address and value show their edge only under the pointer or
  while typed into. Nothing is drawn in a monospace: addresses take the page's font.
- **The open sheet tab** has the accent along its top edge, where it meets the sheet, and no box.

### Added

- **`TabulaIssues`' `bar` and `modal`** for the `sheet` variant: `:bar="false"` leaves out the bar
  with the counts, for a host that shows them by its own buttons; `:modal="false"` takes the lower
  part of the screen only (`--tabula-issues-sheet-height`), with nothing over the rest, and stays
  open while the chosen issue's cell shows above it. The sheet rises and the scrim fades.
- **The example** in the new look: the page's title, the draft's state, the check's state, Kontrol
  et and Değişiklikleri uygula in one bar; the tools in one row without edges, the formula bar,
  the sheet with its issues beside it and the tabs in one card; the row density and the zoom in one
  menu ("Normal · %100"); the language as a globe with "TR". Kaydet is in Dosya and on Ctrl+S, and
  F8 and Shift+F8 walk the issues. On a phone: the title with ⋯, one row of tools, the sheet edge to
  edge with 12 rows, the tools as tiles in a short sheet, and the issues over the lower half of the
  screen. Its tooltips are smaller on a phone.

### Fixed

- **The totals list opened with the keys keeps the keys' item** when the pointer rests where the
  list opens: only a real move of the pointer takes the highlight.

## [0.5.1] — 2026-11-24

A record fills its row: a product picked, or matched by its name or its code, brings its code, its
price and its currency with it, and a column of codes in an import goes to the product. The
packages add, and a lookup with no `fills` works as before; what changes is the words a lookup
matching none or several shows, and the header's menu button, which no longer covers the header.

### Added

- **A record fills its row** (canvas items 130–135, design AI). A lookup's `fills` names the
  fields its record fills, and a record's `values` what it says of them: written with the record,
  picked or matched by a name or a code, in the same step, and emptied when the cell holds no
  record (`lookupFills`). `LookupResolver.match()` says what names would be matched to, writing
  nothing. The grid tints a filled cell and names its record in the tooltip and the formula bar,
  and marks what is typed in the list's entries. `suggestColumns` sends a header naming a field a
  lookup fills, such as "SKU", to the lookup (`lookup`); `isLookupValue` is exported.
- **The example** fills a product's code, current price and currency from the catalogue, lists
  each product with its code and price, and in an import sends a column of codes to "Ürün".

### Changed

- **A lookup matching none or several says so in words a person acts on**: "“SKU-999999” ile
  eşleşen tek bir kayıt yok; düzeltin ya da listeden seçin."
- **The header's menu button no longer covers the header**: while it shows, the words draw back
  from it.

## [0.5.0] — 2026-11-24

Files in and out the way a person works with them: an import shown before anything goes in, with
each column's values and where it goes, written into the rows it finds; a sheet that starts empty,
with a row that adds one; and the rows with issues written out to fix in Excel and import again.
Releases are published from GitHub Actions from now on.

**What changes:** a row holding nothing anyone gave it is no longer checked or sent, so a new,
untouched row shows no required errors. `ColumnMatch` and `TableImport` give more, and the totals
row's choice is no longer a `<select>`.

### Added

- **Importing a file the user looks over first** (canvas items 116–120 and 128, design AF).
  `suggestColumns` says where each column would go and why, `suggestMatch` finds the column that
  names the sheet's rows, `matchRows` the rows each value names, and `applyImport` writes into
  them, adding or leaving out the rest, as one change. `importTable` takes a `key` column and gives
  each column's first values and its unreadable cells; `headerKey` is how a header is remembered.
- **A row after the last, and a sheet with no rows** (items 122–125, design AG). The grid's
  `new-row` adds a row when pressed, and a sheet with no rows takes a paste from its first cell.
  `TabulaSheetTabs` takes `addOptions`: + then offers ways to add a sheet, and `add` says which.
- **The rows with issues, as a file** (items 126–128, design AH). `exportTable` takes `extra`
  columns before or after the fields'.
- **The example** imports through a window that shows each column's values and the field it goes
  to, remembers where headers went, and updates the rows it finds by SKU. + adds a blank sheet,
  which says how to fill it. "Hatalı satırları indir" writes the rows with issues, each with who
  found it, from the Dosya menu, the issues panel, and a strip over the sheet after a run the
  backend took only part of.
- **Releases are published from GitHub Actions**, with npm's trusted publishing: a pushed `vX.Y.Z`
  tag publishes the three packages, with provenance, and no npm token is kept anywhere
  (`.github/workflows/publish.yml`, `scripts/publish-packages.mjs`).

### Changed

- **A row holding nothing anyone gave it is neither checked nor sent** (`isBlankRow`): every
  field empty or at its default, a formula's aside. Before, such a row showed its required fields'
  errors and a run sent it. It is checked whole once something is typed into it.
- `ColumnMatch` gives `samples` and `unreadable`, `TableImport` gives `keys`, and
  `ColumnStatus` has `key`.
- The issues panel lets what the host puts under it go onto lines of their own.
- **The totals row chooses as a select does**: its words and a chevron, and a list above with a tick
  on the one shown, opened and moved in with the arrow keys, in place of the browser's own select.
- **What opens comes in softly**: the grid's menus, filter and suggestion lists, the tabs' menus and
  the find strip, unless the system asks for less motion. Every button the components draw shows
  the hand.
- **The example** shows the hand on everything pressed, such as the row density and the zoom, and
  what comes and goes with the sheet's state animates: "Renkli", the issues switch's words, the
  strip of a partly refused run, a blank sheet's box.

## [0.4.1] — 2026-11-23

A template's column formats, for everyone who opens it: the alignment and decimals written into a
template are drawn under each user's own, and the example's rules drawer takes the user's into the
template. The packages only add; nothing they did before changes.

### Added

- **A template's column formats, for everyone who opens it** (canvas items 110, 111, 113 and 114,
  design AD). The alignment and decimals in a template's view, `view.columns.formats`, lie under
  each user's own: the grid's `defaultFormats`, and `mergeColumnFormats` in the core, which lays one
  layer over another property by property. `withoutColumnFormats` takes off a user's what a template
  now says the same, so a later change to the template reaches them.
- **The example's** rules drawer has a Biçim tab: the template's formats, each removable, and
  "Tablodaki biçimi al" to write the user's own into it. Once saved, the user's formats that went
  into the template are taken off theirs; with no template chosen, they make a new one. The December
  template centres the currency.

### Changed

- **The example** keeps the sheet as the user has it, its columns, filters and sort, when the
  rules drawer saves a template or makes a new one; before, it opened again in the default view.

## [0.4.0] — 2026-11-19

How cells look, and what a spreadsheet user reaches for around them: a column's alignment and
decimals, colours, bold and italic put on cells by hand and kept with the draft, colour rules in a
schema or a template, columns that fill the sheet, a totals row, zoom, and find and replace. Nothing
of how a cell looks is sent to the backend.

### Added

- **How cells look** (canvas items 89–95, 100 and 103–106, designs Z, AA, AB and AC). Never what
  they hold: nothing of it is sent to the backend.
  - A column's alignment and shown decimals: `ColumnLayout.formats`, `withColumnFormat`, kept with
    the draft, in saved views and in a template's view. `formatCell` takes `{ decimals }`.
  - Colours, bold and italic the user puts on cells: `CellMarks`, kept with the draft (`Draft.marks`,
    the `DraftSaver`'s `marks`), undone with Ctrl+Z in their turn (`UndoHistory.record` takes a step
    kept beside the store), and `rowsMarked` to filter by them. The grid takes `marks`, Ctrl+B and
    Ctrl+I, and `markSelection`, `toggleSelection`, `clearSelectionMarks`, `selectedCells`,
    `selectedFields`.
  - Colour rules in a schema or a template (`styles`): a check's conditions, a fill, a text colour,
    bold, on a cell or the whole row; `rowStyles`, `rowsStyled`.
  - The grid's `fit` (columns sharing the room on their right), `totals` (sum, average, smallest or
    largest under each number column; `summarizeCells` gives `min` and `max` too) and `zoom`.
  - Find and replace: `findCells` and `replaceCells` in the core, `TabulaFind` in the Vue package,
    the grid's `found`, `@find` on Ctrl+H, `showCell`, `shownFields` and `canEdit`.
- **The example** has a format group in its toolbar (bold, italic, text and fill colour, alignment,
  decimals, clear), a "Renkli" row filter, a Renkler tab in the rules drawer, find and replace from
  Toplu düzenle or Ctrl+H, the totals row, density and zoom by the status, and a shortcuts window
  (F1). The December template colours a foreign currency blue and a price under 100 orange.

## [0.3.1] — 2026-11-19

A patch: the issues panel can be closed from its head, and the example's toolbar and sheet are in
cards on one edge, with the issues panel there only while there are issues.

### Added

- **A closable issues panel.** `TabulaIssues` takes `closable`: the `panel` variant then has a
  close button in its head, as the `sheet` variant has, and both emit `close` when it is pressed.
  A host can show the panel only while there are issues.

### Changed

- **The example's toolbar and sheet are in cards, on one edge** (canvas items 74, 75, 77–81 and
  83–87, designs T, W, X and Y). The toolbar is two rows in a card: on top undo, redo, Dosya
  (import and export), Toplu düzenle (percent, amount, round, delete rows), the template joined
  with Kurallar, and the issues switch; under it the row filter, Sütunlar, the view and the search.
  Nothing scrolls sideways: on a narrower screen the file menu and Kurallar go under ⋯, and a
  phone has its tools in a sheet from the bottom. The draft's Kaydet sits beside its save status.
  The sheet's card has the formula bar on top and the sheet tabs and status under it. The issues
  panel is there only while there are issues: it comes in with the first, goes with the last, and
  the switch closes it until the next check.

## [0.3.0] — 2026-11-18

Several sheets of one module kept together, as a spreadsheet keeps its tabs: a workbook in the
core, the tabs under the sheet in the Vue package, which rename, duplicate, reorder and delete
them, and the example's sheets kept that way. The example also keeps a change made just before
its page goes.

### Added

- **Workbooks: several sheets of one module, as tabs.** `Workbook` in the core keeps the sheets in
  the order of their tabs, each with its name, template, draft and what the application keeps with
  it, and which one is open (`createWorkbook`, `addSheet`, `withSheet`, `moveSheet`,
  `removeSheet`, `openSheet`, `readWorkbook`, which reads a draft of one sheet as a workbook of it).
  `TabulaSheetTabs` in the Vue package draws them under the sheet, with each one's errors or a
  tick, + to add one, a double click or F2 to rename, and a menu to rename, duplicate, move or
  delete. A tab is dragged to another place, or moved with Ctrl+Shift and an arrow (item 72).
  The example keeps its sheets in a workbook (its old draft opens as the first tab), each tab with
  its own template; checks and runs are about the open sheet (canvas items 63, 65, 67, 68, 70 and
  71, design R).

### Fixed

- **The example keeps a change made just before the page goes.** A reload, a closed tab or a
  page put out of sight within two seconds of a change, the saver's delay, lost it; so did
  choosing or saving a template in that time. It now saves what waits on `pagehide` and when the
  page is hidden, and a sheet made again saves the rows it carried at once.

## [0.2.1] — 2026-11-18

A patch: the grid keeps the user's place when it is made again over the same rows, the example's
templates outlive a restart, and the menu's Paste says why when the browser refuses it.

### Added

- **Where the user is.** `position()` on the grid gives the active cell, by its row's id and field,
  and the scroll; `restorePosition()` puts the user back there. A grid made again over the same rows
  takes up where the old one stood.

### Fixed

- **The example keeps its place when it makes the sheet again**: after "Sütunu kaydet", a template
  saved or chosen, the sheet is scrolled where it was and the same cell is active. It used to go
  back to the top.
- **The example's templates outlive a restart.** The ones saved or made are kept on disk, in the
  `templates` storage (`.data/templates`); they were in memory only.
- **The menu's Paste says so when the browser will not read the clipboard**, and stays open: "paste
  with Ctrl+V", which needs no leave. It did nothing before.

## [0.2.0] — 2026-11-18

The second release: the sheet as a spreadsheet user expects it, with filters and sorting, search,
the fill handle, several options in a cell, personal views, templates with row checks and
worked-out columns written with help, changes to many numbers at once and a right-click menu; and
the steps around a run, with what the user changed marked, a preview of what a run would do, and
an older draft's fields mapped before it opens.

### Added

- **A template from scratch, in the example.** With no template chosen, Kurallar opens all the same;
  "Şablon olarak kaydet…" asks a name, the server makes the template (`POST
/api/modules/price-update/templates`, its id from its name) and the sheet opens with it. So a
  formula can be saved without a template chosen first. The rules drawer no longer closes on a
  click outside it, in the sheet or in that window, as Naive UI closes a drawer with no mask.

- **The example, closer to the CRM.** The sheet, the issues and the rules drawer's items sit in
  `AppCard`s, as every part of a CRM page does; the counts over the sheet count to their new value
  (`AppNumberAnimation` now counts from the value it showed last), and the search waits for the
  typing to stop with `refDebounced` from `@vueuse/core`, as the CRM's searches do.

- **A right-click menu.** On a cell: cut, copy, paste, clear, fill down and right, add rows above
  or below, take rows out, filter by the cell's value, sort. On a row's number the row items; on a
  header, its own menu. A click outside the selection selects first; the cell's issues head the
  menu; Shift+F10 and the menu key open it at the active cell. `menu-items` adds the host's items
  (with `children` for a submenu) and `@menu` says which was chosen; the example adds Yüzde uygula,
  Tutar ekle and Yuvarla. Ctrl++ and `insertRows()` add rows.
- **Addresses in formulas** (canvas items 57–60). `formulaFromAddresses` reads "D" or "D2" as the
  field of column D in the same row; the example's formula field offers that column first as an
  address is typed, shows each field's letter, and writes addresses as labels when left. The
  formula bar shows a worked-out column's formula by the fields' labels (it showed their keys),
  each field in a colour of its own (`formulaParts`, `ActiveCell.formula` and `references`), and
  the grid colours those columns while the cell is active (`--tabula-ref-1` to `--tabula-ref-6`).

- **Mapping an older draft's fields.** A draft now keeps each field's label (`DraftField.label`;
  drafts saved before read as they were). `mapDraft` says what opening a draft would do to each
  field, its first values, the rows that lose a value and the values a new type cannot read;
  `suggestRenames` pairs a field the schema lost with a new one of the same type and a shared
  word in its name. `TabulaDraftMapping` in the Vue package draws it, with a list to map or drop
  each field (design J, canvas items 49 and 51–55). The example opens it for a draft saved under
  another schema, keeps the draft untouched and saves nothing until the user decides, then opens
  the draft with its fields mapped and saves it under the new schema, or lets it go. Before, it
  opened the server's rows instead and wrote over the draft at its next save.

- **What the user changed.** `SheetChanges` in the core follows each cell that holds other than it
  did when the sheet was loaded, and each row added, compared as the backend reads values;
  matched by a key field, a draft opened later shows its changes against the server's rows.
  `rowsChanged` filters a view to them, `summary()` counts them. The grid marks a changed cell
  in its top left corner (`changes`, `--tabula-changed-mark`). The example has "Tüm satırlar" and
  "Değişenler" over the sheet, with the counts.
- **Changing numbers in bulk.** `adjustSelection()` on the grid raises the numbers selected by a
  percentage, adds an amount or rounds them to a step, exactly and to the column's digits, as one
  step to undo; `adjustValue` in the core works out one value. The example's toolbar has
  "Yüzde uygula", "Tutar ekle" and "Yuvarla".
- **Searching the sheet.** `rowsContaining` keeps the rows where a cell holds the text as the cell
  shows it, case aside the language's way. The example searches as the user types.
- **Taking rows out.** Ctrl+− takes out rows selected whole; with cells selected it first selects
  their rows. `removeRows()` takes out the rows the selection spans. One step to undo; a row on its
  way to the backend stays. The example's toolbar has "Satırları sil".
- **Column letters** over the headers with `column-letters`, A, B, C as the columns stand.
- **The issue panel shows the cell's address and the row's name**, given the grid's `addressOf`
  (`address-of`) and `name-field`.
- **In the example**, İşle is now "Değişiklikleri uygula" (Uygula on a phone), held back while
  errors stand with "Uygulamadan önce N hatayı düzeltin." beside it and at the foot of the issues.
  These are items 36–43 of the design canvas, from the user's own designs.

- **A preview before a run.** A pre-flight answer may say what each row would do, in `plan`:
  `create`, `update` with the fields that would change and the values the backend holds now, or
  `unchanged`. `session.plan()` reads it against the sheet as it stands, a row changed since the
  check as `unknown`, and `session.blocked()` counts the rows an error holds back.
  `TabulaPreview` in the Vue package draws it: counts, a filter by kind, each row's fields from
  the old value to the new, and its warnings; choosing a row emits `select`. A `--tabula-info`
  colour marks new records. In the example (design H), İşle checks the sheet when needed and opens
  the preview, with "N satırı işle" to go on; its server keeps a price list to answer from, and
  opens with three discontinued products rather than one in nine, so the errors can be put right
  by hand.

- **Filling, as in Excel.** The square on the selection's corner drags a fill down, up, across, or
  across the corner for a block (down first, then across from every row it reached):
  numbers go on by their step, a date a day at a time, dates on one day of the month by months, a
  name ending in a number counts on with its leading zeros, and anything else repeats; Ctrl or
  Alt held when letting go swaps a series and copies. Double-clicking it fills down as far as the
  column beside goes. Ctrl+D and Ctrl+R copy the selection's first row down or first column across.
  A fill is one step to undo, writes only into the rows shown and passes over columns that cannot
  be edited. Not drawn on a touch screen.
- **Writing formulas, with help.** `formulaCaret` in the core says what is being typed at a
  caret (a field after "[", or a function's name) and which call and argument the caret is in;
  `formulaWithLabels` and `formulaWithKeys` write a formula with the fields' labels and back.
  `functionHelp` in the Vue package says what each of the 16 functions takes and does, in Turkish
  and English. The example's rules drawer has a second tab, Hesaplanan sütunlar (design G): the
  template's own columns, a formula field that completes fields and functions and shows the call's
  arguments, the values on the first rows as it is typed, and the column in the sheet once kept.
- **Multi-select cells**: a field of several options is edited in a list of them to tick, under
  the cell. Typing finds them, Space or a click ticks, Enter ticks what a search found and, with
  nothing typed, writes what is ticked in the options' own order; Escape leaves the cell as it was.
  Its filter lists each option once and keeps the rows holding any option ticked (`filterKeys` in
  the core gives a cell's keys, one per option). The example has a Kanallar column; the playground
  one with `?channels=1`.
- **A rules drawer in the example** (design E): the template's row checks as sentences with the
  rows each catches now, and a form to write one: the field, what it must be, against a value or
  another field, when, Hata or Uyarı, and its own Turkish and English words. The count follows
  every keystroke, "Satırları göster" narrows the sheet to those rows, and "Şablonu kaydet" sends
  the template to the example's server, which checks it against the module schema before keeping
  it. For an editor of its own: `rowsBreaking` in the core and `describeCheck` in the Vue package.
- **Row checks**: rules about a row rather than one cell, in a schema's or a template's `checks`.
  A check asserts a condition on one field (filled, empty, or compared with a value or another field)
  when its conditions hold: "Not is required when Aktif is no", "Yeni fiyat cannot be below Mevcut
  fiyat". Its issue lands on that field's cell as an error or a warning, worded by the grid in
  Turkish or English from the check, or in the check's own words. `SheetValidator` checks again only
  the checks that read the field a change touched. New issue codes `check_filled`, `check_empty` and
  `check_compare`; the types `RowCheck`, `RowCondition`, `CheckInput`, `ConditionInput`,
  `CheckSeverity`, `Comparison` and `ConditionOp`, and `breaksCheck` and `checkFields`. The
  example's template adds a warning on price cuts and a note required for an early start.
- **Templates**: the sheet as an authorized user prepares it for a task, on the module schema
  and under each user's views. A template changes headers, requires fields, closes columns, narrows
  limits, gives new rows a value, adds columns of its own (a helper, or a formula, never sent) and
  says how the sheet opens; it never loosens the schema, and a `fixed` module takes none.
  `readTemplate`, `templateProblems` (each problem where the template wrote it) and
  `applyTemplate` (error code `invalid_template`), with the types `GridTemplate`,
  `TemplateFieldChange` and `TemplateProblem`. The example has "Aralık zam listesi" and a template
  menu; another template makes the sheet again with the same rows.
- **A field's `default`** in the schema: a new row's value, checked against the field's type,
  options and limits; not for a lookup, a formula or a unique field. `withDefaults` gives it to the
  rows a paste adds past the last and the rows an import brings.
- **Saved views.** A user keeps the sheet as they arranged it (columns, widths, filters, sort)
  under a name, and opens the page in the one they choose. The core has the document and its
  changes: `emptyViews`, `addView`, `updateView`, `renameView`, `removeView`,
  `setDefaultView`, `readViews` (error code `invalid_views`), `viewFor` for a schema that has moved
  on, `sameView` to tell a view changed, `viewNameProblem`, and the types `SavedView`,
  `SavedViews`, `ViewState` and `ViewNameProblem`. The example has the menu, the name dialog and
  `AppInput`, and keeps the views in the browser.
- **`fillValues`** in the core, with `FillMode` and `FillOptions`: the values a fill writes,
  worked out exactly, numbers as decimal text.
- **Thin scroll bars**, as the CRM draws them: a 5px rounded thumb on a clear track that turns the
  pointer into a hand and darkens under it, and can be dragged. The grid and the issue panel hide
  the browser's own bar, which ignores `cursor`, and draw their thumbs over the edges of the sheet
  and of every list; wheel, keys and touch scroll as before. Set with `--tabula-scrollbar`,
  `--tabula-scrollbar-hover` and `--tabula-scrollbar-size`. The thumbs stay clear of the
  header and the pinned columns, the sheet scrolls 10px past its edges so they never cover a cell,
  and the lists' run in their panel's padding. The example gains `AppScrollbar` (Naive UI's bar
  in the same colours) for its toolbar, and the CRM's `scrollbar-thin` for an area that cannot be
  wrapped.
- **`TabulaFormulaBar`**: the active cell's address and value above the sheet. An address typed and
  Entered goes there; a value typed is written as typing it into the cell writes it, into the cell
  it was typed for even when a click has moved the selection on. A formula column shows its formula,
  read only.
- **`TabulaStatusBar`**: the rows and issues counted, the cells selected, and the sum and average of
  their numbers, worked out exactly by the core's new **`summarizeCells`**. `start` and `end` slots
  take what the application adds.
- **`TabulaGrid` exposes** what the bars read: `cell`, `selected`, `rows`, `issueSummary`,
  `goToAddress`, `writeCell` and `formatValue`. **`columnName`** and **`parseAddress`** turn a
  column's place into its letters and back, as the columns stand on screen.
- **Colours by sign.** A numeric field takes `"tone": "sign"` in the schema: a rise is shown in
  green with its plus, a fall in red. `FieldTone` is its type.
- **A row's number carries a mark** for the worst issue on any of its cells, hidden columns too.
- **`TabulaIssues` says who found each issue**, the browser or the server, and has a `sheet`
  variant for phones: a bar with the counts that opens the list from the bottom of the screen,
  closes on choosing an issue, opens with `v-model:open`, and takes buttons in an `actions` slot.
- **`examples/nuxt`**, the grid in a Nuxt 4 application set up as the IONSIS CRM is: Naive UI used
  only through `App*` atoms, Tailwind 4 and TypeScript, one palette for Naive UI, Tailwind and the
  grid, and server routes that answer in the grid's contract. It follows the chosen designs: a
  side panel, the formula bar and the status bar on a desktop; icon buttons a finger wide, the
  issues as a sheet and the actions at the bottom on a phone. Drafts are kept in the browser, CSV
  goes in and out, and the rows are fetched by the browser rather than sent in the page. It is drawn
  on the server; its test starts the built server and checks the page it sends, on CI with the rest.
  Its atoms follow the CRM's: a tooltip that stays on a phone's screen, one modal shape with a
  scrolling body, a drawer and its content, numbers that count, a button whose icon turns, and the
  language select with flags; what changes state fades, and reduced motion turns it off.
- **Sorting and filtering in the header.** A column's menu sorts it either way and opens its
  filter: the values it holds with their counts, a search, and a range for numbers and dates.
  `v-model:filters` and `v-model:sort` keep them; a sorted header shows its arrow, a filtered one a
  funnel, and `aria-sort` says the same to a screen reader. The values listed are those the other
  columns' filters keep.
- **The core's filters**: `rowsMatching`, `rowOrder`, `compareValues`, `distinctValues`,
  `filterKey` and `hasRange`, with the types `ColumnCondition`, `ColumnFilters`, `ColumnSort` and
  `DistinctValue`. Values are told apart by what they are (12.5 and "12.50" are one), text sorts in
  the language's order with numbers read as numbers, and cells not of the column's type and empty
  ones stay last whichever way a column sorts.
- **`RowView` takes named filters and a sort**: `filter(fn, name)` and `clear(name)`, so the
  grid's column filters (`"columns"`) and a page's own, such as the issue panel's `"issues"`, stand
  side by side; `sort(order)` with a `RowOrder`, and `sorted` and `arranged` beside `filtered`.
  While sorted, a row shown again goes to its place in the order and rows added go at the end.
- **The example shows that it waits**, as the CRM does: the grid's place spins with "Tablo
  hazırlanıyor…" until the rows are in, and says "Satırlar yüklenemedi." with a "Yeniden dene"
  button if they could not be fetched. `AppButton` spins by itself while the promise its click
  returns runs, and a second click meanwhile does nothing; `AppSpin` is the spinner atom.
- **`DESIGN.md`, `CLAUDE.md` and `AGENTS.md`**: the palette, the layouts chosen for desktop and
  phone, the parts decided for and against, the component and motion rules, and how work is done
  here, written down once.

### Changed

- **The formula bar shows a worked-out column's formula by the fields' labels**, each in the colour
  its column takes in the sheet, in a read-only element rather than an input; it showed their keys.
  `ActiveCell` carries the formula in pieces (`formula`) and the fields it reads (`references`).
- **A right click on the grid opens the grid's own menu**, not the browser's, except while a cell
  is being edited.
- **Drafts keep each field's label** (`DraftField.label`); drafts saved by 0.1.0 open as before.
- **`RowView.clear()` without a name takes every filter and the sort away**; `clear(name)` takes
  one filter. `filtered` now means a filter stands; `arranged` is true for a filter or a sort.
- **`TabulaIssues` draws issues as cards**: where, what, who found it and "go to cell", tinted by
  severity, with the counts as chips. The class names a page or a test reads stay as they were.
- **`@nouxwell/tabula-nuxt` registers the bars** too: `TabulaFormulaBar` and `TabulaStatusBar`.
- **Text in the accent colour is a step darker** on light and lighter on dark
  (`--tabula-accent-text`), so links and buttons pass 4.5:1; `--tabula-positive` and
  `--tabula-negative` colour a column by sign.

- **IONSIS's palette is the default**, light and dark. The colours an application changes are a
  few, on the class `tabula-theme` that the grid and the issue panel both carry: `--tabula-accent`,
  `--tabula-bg`, `--tabula-bg-alt`, `--tabula-fg`, `--tabula-muted`, `--tabula-error`,
  `--tabula-warning`, `--tabula-success`, `--tabula-radius`, `--tabula-radius-small`,
  `--tabula-font-family` and `--tabula-font-size`. Lines, the selection and the tints of a cell with
  an issue are worked out from them, and each can still be set on its own; the panel's
  `--tabula-issues-*` colours follow the grid's. The grid takes the page's font unless told
  otherwise.

### Fixed

- **No BigInt literals in the core.** A build that aims at an older JavaScript, as Nuxt's server
  build does, warned that `10n` and the like may not run. The formulas' decimals now make their
  constants with `BigInt()`; nothing else changed.

## [0.1.0] — 2026-11-18

The first release: a sheet that is drawn, typed into, pasted into and checked as the user works,
taken to a backend through the application's own adapters, and kept as a draft.

### Added

- **Three packages on npm**: `@nouxwell/tabula-core`, `@nouxwell/tabula-vue` and
  `@nouxwell/tabula-nuxt`, versioned together, each with its readme and licence. Their types work
  under the module resolution Vite and Nuxt use and under Node's (`NodeNext`). The script
  `check:packages` packs them, installs the tarballs into an empty project and uses them from
  there, on CI as well.
- **The repository skeleton.** A pnpm workspace holding the three packages, a playground that runs
  them from source, and the build, type-check, test and lint set-up.
- **`ModuleSchema`** reads and checks the module schema a backend sends. The field types are
  nouxwell/tabula's (`enum` arrives as `options`) plus `percent` and `lookup`. The rules are `min`
  and `max` as decimal text, `minLength`, `maxLength` and `unique`. Every problem is reported at
  once with its place, and an unknown property or rule is refused rather than skipped.
- **`RowStore`** holds a sheet's rows under ids that never change, with transactions that count a
  revision, record what they changed in a form that can be undone, and take everything back when
  they throw.
- **`Selection`** keeps the active cell, the selected range and the corner Shift moves, the way
  Excel does, including Ctrl and an arrow.
- **`parseTsv` and `toTsv`** read and write clipboard text as spreadsheets do, quoted cells with
  line breaks included. A line break inside a cell is always `\n`, though the Windows clipboard
  turns it into `\r\n` on the way through.
- **Column sizing**: `resolveColumnSizing`, `autoColumnWidth`, `clampColumnWidth` and
  `headerDisplayText`, with a 100 to 320 pixel automatic width, a separate 1,000 pixel limit for
  dragging, and headers cut at 100 characters.
- **`TabulaGrid`** in `@nouxwell/tabula-vue` draws only what
  is on screen, moves and edits as Excel does, copies and pastes blocks, sizes columns from their
  headers and lets the user drag or fit them, and comes in light, dark and system themes. Text that
  arrives without a key press, from an input method or dictation, starts an edit like typing does.
- **`@nouxwell/tabula-nuxt`** registers `TabulaGrid`, drawn in the browser only.
- **Browser tests** that build the playground and drive the grid with a real keyboard, mouse and
  clipboard, on CI as well.
- **Reading and writing values**: `readInput`, `formatCell`, `editText` and `valueProblem`, with
  `VALUE_SETTINGS.tr`, `VALUE_SETTINGS.en` and `defineValueSettings`. Numbers are held as decimal
  text and dates as ISO text. Text is read as nouxwell/tabula reads an imported file, rule for
  rule; text that cannot be read stays in the cell with a problem coded as `RowErrorCode` codes it.
- **A date field's own `pattern`** in the module schema, as `Field::pattern()` has on the PHP side.
- **`conformance/values.json`**, run by both this package and nouxwell/tabula
  (`conformance/php/check.php`), so the two sides read and write every value alike. From
  nouxwell/tabula 0.9.0 that includes dates: neither side rolls 31.02.2026 into March or reads
  05/03/2026 as 3 May.
- **`TabulaGrid`** shows values the sheet's way, reads what is typed and pasted, and marks a cell
  holding text it could not read. Its `value-settings` prop takes any `ValueSettings`.
- **`SheetValidator`** checks a sheet against the schema's rules (`required`, `min`, `max`,
  `minLength`, `maxLength`, `unique`, and each value's type) and keeps the result current, checking
  only what a change touched. Issues are bound to row ids and field keys and carry a code and
  params. A repeated value points at the first ten other rows holding it and counts the rest, so
  one paste over 50,000 rows stays cheap.
- **`TabulaIssues`** lists a sheet's issues with counts, Previous and Next, and emits the one
  chosen. `TabulaGrid` marks errors and warnings on their cells with Turkish or English tooltips
  (`locale`), takes a shared `validator`, and goes to a cell with `goTo(rowId, field)`.
- **`UndoHistory`** makes each transaction on a store one step to take back and make again, 100
  by default. A step taken back is a change of its own with the origin `"undo"` (`"redo"` the
  other way), and rows come back under the ids they had. A listener writing in answer to an undo
  ends the way forward rather than tangling the order.
- **`RowStore.revert` and `replay`** take a change back and make it again as one new change.
  Removed rows go back to their places in one pass, however scattered. A sheet that has moved on
  is refused with the new error code `conflict`, and nothing is written.
- **`TabulaGrid`** undoes with Ctrl+Z and redoes with Ctrl+Y or Ctrl+Shift+Z, selecting and
  scrolling to what changed, whoever asked for the step. It keeps a history of its own or takes
  one as `history`, and exposes `undo()` and `redo()`.
- **`SheetSession`** checks a sheet with the backend and sends it to be processed, through the
  adapters an application gives it (`SheetAdapters`: `preflight`, `process`, `processStatus`,
  `cancelProcess`). The backend's issues are merged with the local ones; an issue on a cell changed
  since its answer was asked for is marked stale, not fixed. Rows that went through are locked and
  not sent again, `removeSucceeded()` leaves the rest. A run with no answer goes `unknown` and is
  sent again under the same idempotency key, or asked about, never run twice. A `pending` run is
  followed to its end, and a failed request is kept apart from the issues of the data.
- **The contract**: `SheetRequest`, `ProcessRequest`, `CheckResponse`, `ProcessResponse` and
  `IssueInput`, with `readCheckResponse` and `readProcessResponse` to check an answer against it.
  Only fields with `submit` are sent, a lookup as its id.
- **Issues** carry `blocking` and `stale`, and the summary counts stale ones apart. `IssueSet` is
  what the grid and the panel read: a `SheetValidator`, or a session's `issues`.
- **`TabulaGrid` and `TabulaIssues`** take `issues`, a validator's or a session's. The grid takes
  `results`: each row's number shows its result, an issue about a whole row is shown there, and a
  processed row cannot be changed. A stale issue has a grey corner, and the panel lists it apart.
- New error code `invalid_response`, for an answer that is not in the contract's shape.
- **Drafts**: `createDraft`, `readDraft` and `openDraft`. A draft holds the rows under their ids,
  each row's result, a run with no answer, the column widths and the schema version. `openDraft`
  sends a draft of another schema version back for review, with the fields added, removed,
  retyped and renamed, and opens it only with `accept`. `SheetSession` takes what a draft kept as
  `restore` and gives it with `persisted()`: a processed row opens locked, a run with no answer
  opens `unknown`.
- **`LookupResolver`** matches the names typed or pasted into lookup cells to records, through the
  application's `resolve` adapter: all the names of a paste in one request per lookup, in batches
  of 200, with answers kept for a minute. A name that means exactly one record becomes it; others
  stay as typed. It also serves the editor's `search`.
- **A lookup holding text is an error**, `not_matched`: only a record has an id to send.
- **`TabulaGrid` lists a lookup's records under the editor** as the user types (`lookups`), and
  an options field's choices, Alt+Down for all of them. Arrows, Enter, Tab, Escape and the mouse
  work the list; Enter picks on its own only the one record that fits, and a disabled record is
  never picked.
- **`UndoHistory`** keeps a lookup's matches in the step of the edit they came from (`joins`), and
  `RowStore.revert` and `replay` take several changes as one.
- **`RowView`**, the rows on screen: all of them, or those a filter keeps (`rowsWithIssues`,
  `rowsWithResult`, or any predicate), applied at a moment and again on `refresh()`. Rows added
  while it filters are shown, and `show(rowId)` brings back one it left out. `IssueSet` gains
  `hasIssues(rowId)`.
- **`TabulaGrid`** takes a `view`: row numbers stay the sheet's, a paste writes only into the rows
  shown, and `goTo` shows a row the filter left out. **`TabulaIssues`** has a switch for only the
  rows with issues, bound with `v-model:only-issue-rows`, and a Refresh button (`refresh-rows`).
- **CSV.** `parseCsv` and `toCsv` read and write CSV as spreadsheets do, the delimiter told from
  the first line (`detectDelimiter`), and `decodeText` reads a file as UTF-8 or else as
  Windows-1254. `importTable` turns a table into rows, matching headers to fields by label or key
  and reading each cell as a paste does, and says which columns matched, which were passed over and
  which required fields are missing. `exportTable` writes rows the sheet's way, guarding text that
  a spreadsheet would run as a formula; `csvDelimiterFor` picks `;` where the comma is the decimal
  mark.
- **Formulas.** A schema field can have a `formula` over the other fields of its row, by key in
  brackets, in a spreadsheet's language with English function names. `parseFormula` turns it into
  a tree that is worked out, never run as code, in decimals rather than floats. Sixteen functions
  are built in, an application can add its own, and what cannot be worked out is an error value
  (`#DIV/0!`, `#VALUE!`, `#NAME?`, `#NUM!`) shown in the cell and reported as `formula_error`. A
  formula that does not parse, reads an unknown field or goes round in a circle refuses the schema;
  a formula field is never editable. New error code `invalid_formula`.
- **`FormulaEngine`** keeps formula fields worked out inside the change that called for them, and
  `applyFormulas` fills rows before a store exists. **`RowStore.derive`** is how: work that belongs
  to every change, written into it, so an edit and what follows from it are one revision, one
  notice and one undo step. `TabulaGrid` marks a formula column with ƒx and shows its formula in
  the header's tooltip; an undo selects what the user changed, not what was worked out from it.
- **Hiding and pinning columns.** `ColumnLayout` (`order`, `hidden`, `pinned`, by field key) with
  `arrangeColumns` and `withColumn`; keys the schema no longer has are passed over. `TabulaGrid`
  takes it as `v-model:columns`, and a header's menu pins, hides and shows hidden columns again.
  Pinned columns come first and are held in place with CSS `sticky`, so they do not lag behind a
  sideways scroll; the selection and the active cell are drawn with them. A paste passes over a
  hidden column, and going to an issue in one shows it. A draft keeps the layout, following
  renamed fields.
- **`DraftSaver`** saves a sheet a moment after the user stops changing it, and when asked, one
  save at a time, under an id made in the browser so a save repeated is the same draft. A failed
  save leaves the sheet as it is and says so. New error code `invalid_draft`.
- **Rows a server checks the same way.** A pre-flight check or a run sends each value in the form
  the grid writes it. Text a host loaded, such as "1.234,56" in a money column, goes as
  "1234.56", and the grid holds it to its rules and to uniqueness as that value; "12,5" in an
  integer column goes as 12.5, for the server to refuse for the same reason. `SheetValidator`
  gains a `settings` getter. The `checks` cases in `conformance/values.json` are whole rows in
  which `SheetValidator` and nouxwell/tabula's `Tabula::checkRows()` must find the same issues.

[Unreleased]: https://github.com/nouxwell/tabula-grid/compare/v0.10.0...HEAD
[0.10.0]: https://github.com/nouxwell/tabula-grid/compare/v0.9.1...v0.10.0
[0.9.1]: https://github.com/nouxwell/tabula-grid/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/nouxwell/tabula-grid/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/nouxwell/tabula-grid/compare/v0.7.1...v0.8.0
[0.7.1]: https://github.com/nouxwell/tabula-grid/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/nouxwell/tabula-grid/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/nouxwell/tabula-grid/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/nouxwell/tabula-grid/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/nouxwell/tabula-grid/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/nouxwell/tabula-grid/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/nouxwell/tabula-grid/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/nouxwell/tabula-grid/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/nouxwell/tabula-grid/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/nouxwell/tabula-grid/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/nouxwell/tabula-grid/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/nouxwell/tabula-grid/releases/tag/v0.1.0
