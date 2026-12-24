# Design system

The tokens are CSS variables in `src/index.css`. The shared parts are in `src/components/ui/`. Views use both and set no colours, distances or control heights of their own.

::: info Work in progress
The tokens for space and the layout parts are new. Most views still use plain Tailwind distances such as `px-5`, and are moved over one at a time. Use the tokens and parts in new views.
:::

## Design page

The browser demo has a page with every token and shared part, in four themes and three densities. Start `bun run demo` and open <http://127.0.0.1:5199/demo.html?window=design>. A test fails when a token or a part is missing from it. The page is not part of a release.

## Space

The scale is 0, 2, 4, 8, 12, 16, 24, 32 and 48 pixels at the default text size. The values 6, 10 and 20 are allowed only inside the shared parts. The variables are in rem, so they grow with the text size.

Choose a variable by its role. The value follows the density in **Settings > Appearance**.

| Variable | Compact | Default | Comfortable | Use |
|---|---|---|---|---|
| `--space-inline` | 8 | 8 | 8 | Icon and text, chips in a row |
| `--space-control-x` | 8 | 12 | 12 | Sides of buttons, fields and menu entries |
| `--space-stack-tight` | 2 | 4 | 4 | A title and its second line |
| `--space-stack` | 8 | 12 | 16 | Fields and rows of one group |
| `--space-section` | 16 | 24 | 32 | Between groups |
| `--space-panel` | 12 | 16 | 24 | Inside panels and cards |
| `--space-dialog` | 16 | 24 | 24 | Inside dialogs |
| `--space-page-x` | 12 | 24 | 24 | Left and right edge of a view |
| `--space-page-y` | 8 | 16 | 24 | Top and bottom edge of a view |

In a class name, write the variable in parentheses: `gap-(--space-stack)`, `px-(--space-page-x)`.

## Sizes, lines and corners

| Variable | Default | Use |
|---|---|---|
| `--control-h-sm` | 24 | Controls inside a row |
| `--control-h` | 32 | Buttons, fields and menus |
| `--control-h-lg` | 40 | Setup, main action of a page |
| `--target-min` | 24 | Smallest area that can be pressed |
| `--row-h`, `--row2-h` | 40, 60 | Rows with one and two lines |
| `--icon-sm`, `--icon-md`, `--icon-lg` | 12, 16, 20 | Icons |
| `--width-text` | 72 characters | Reading text |
| `--width-narrow`, `--width-normal`, `--width-wide` | 640, 880, 1200 | Content of a page |
| `--line` | 1 | Borders and dividers |
| `--line-mark` | 2 | Open tab, selected row, focus |

With touch, the three control heights and `--target-min` are 44 pixels.

| Corner | Radius | Use |
|---|---|---|
| `rounded-sm` | 6 | Chips, checkboxes, keys, small buttons |
| `rounded-md` | 10 | Buttons, fields, rows |
| `rounded-lg` | 14 | Panels, menus |
| `rounded-xl` | 20 | Dialogs |

Plain `rounded` is a Tailwind value outside this list. The radius of an inner corner is the outer radius minus the padding between them.

`--color-border` divides regions and rows. `--color-border-control` is the edge of fields and other controls, and has a contrast of 3:1.

## Layout parts

| Part | Content |
|---|---|
| `ViewHeader` | Title, description, help and the actions of the whole view |
| `Toolbar` | Search, filters, and at its end the order or the layout |
| `Section` | Title and content of a group, without a frame |
| `Panel` | Title and content of a group on its own plane |
| `Stack` | Sets the distance between its children |

`ViewHeader` and `Toolbar` start at `--space-page-x`. The content below them has to use the same edge:

```tsx
<div className="flex h-full flex-col">
  <ViewHeader title="Memory" description="Notes that agents keep between sessions" actions={<Button>Add</Button>} />
  <Toolbar label="Filters" end={<SortMenu />}>…</Toolbar>
  <div className="min-h-0 flex-1 overflow-auto px-(--space-page-x) py-(--space-page-y)">
    <Stack gap="section">
      <Section title="This project">…</Section>
      <Section title="All projects">…</Section>
    </Stack>
  </div>
</div>
```

In a list whose rows reach the window edge, the padding is on the rows instead: `px-(--space-page-x)` on each row and none on the list.

## Rules

### The parent sets the distance

A part has no outer margin.

```tsx
// Wrong: the card decides how far away its neighbour is.
<div>
  <Card className="mb-3">…</Card>
  <Card>…</Card>
</div>

// Right
<Stack>
  <Card>…</Card>
  <Card>…</Card>
</Stack>
```

### More space between groups than inside them

```tsx
// Wrong: the second heading is as far from its own fields as from the first group.
<div className="space-y-4">
  <h3>Name</h3><TextInput />
  <h3>Address</h3><TextInput />
</div>

// Right
<Stack gap="section">
  <Section title="Name"><TextInput /></Section>
  <Section title="Address"><TextInput /></Section>
</Stack>
```

### One left edge

```tsx
// Wrong: header 20, toolbar 12, content 16 pixels
<header className="px-5">…</header>
<div className="px-3">…</div>
<div className="p-4">…</div>

// Right
<ViewHeader title="Agents" />
<Toolbar label="Filters">…</Toolbar>
<div className="px-(--space-page-x) py-(--space-page-y)">…</div>
```

### Controls in one row have one height

```tsx
// Wrong
<TextInput className="h-7" />
<Button size="sm">Add</Button>

// Right: both follow --control-h
<TextInput />
<Button>Add</Button>
```

### No panel inside a panel

Use `Section` for groups inside a `Panel`, or rows with a divider.

## Check

`src/components/ui/__tests__/spacing.test.ts` finds spacing outside the scale and plain `rounded`. `spacingExceptions.json` next to it lists the views that use the tokens (`moved`) and the number of exceptions in each file. In a moved view the number cannot rise. In the others it is only recorded.

After you move a view, add its file or folder to `moved` and write the numbers again:

```bash
UPDATE_SPACING=1 bunx vitest run src/components/ui/__tests__/spacing.test.ts
```

## Colour

Status colours show status. Amber means that a person has to act or that something is stuck. Every pair of text and background is checked for a contrast of 4.5:1 in all four themes by `src/lib/__tests__/tokenContrast.test.ts`.
