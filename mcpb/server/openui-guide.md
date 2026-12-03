# render_ui guide (OpenUI Lang)

`render_ui({title, program})` turns an OpenUI Lang program into a page that opens in the user's browser. The user sees a file, not a chat artifact. The page has no data access: put the numbers you already queried and aggregated into the program as literals. No JavaScript is accepted. Personal data follows the same rule as chat answers (the database guide's §1): the page is saved as a file.

## Writing the program

- `root = Card([...])` first; every other statement must be reachable from `root` or it does not render.
- Positional arguments only, never `name: value`. Lists need `[...]` even for one item. `null` skips an optional argument in the middle.
- Put data as literals at the end: `orders = [{region: "North", total: 1200}, ...]`. Pluck a column with `orders.total`.
- Built-ins: `@Count @Sum @Avg @Min @Max @First @Last @Filter(list, field, op, value) @Sort(list, field, "desc"?) @Round @Abs @Floor @Ceil @Each(list, "item", template)`; ternary `cond ? a : b`; `+` joins strings.
- State works without a backend: `$region = "all"`, bind it with a `$binding` prop (`Select(..., $region)`), and anything reading `$region` re-renders. Use it sparingly; most summaries need none.
- Every `Button` needs an explicit action (`@Set($var, value)`, `@Reset($a, $b)`, `@OpenUrl(url)`, or several via `Action([...])`). There is no assistant behind the page: no `FollowUpBlock`, no `@ToAssistant`, no `Query`, `Mutation` or `@Run`.
- Inline blocks (`Text`, `BoldText`, `IconText`, `MetricIndicator*`) go only inside card items, never directly in `Card`.
- Images: only real `https://` URLs. Otherwise skip images.
- Format numbers as strings yourself where you want units or separators (`"$1.2M"`, `"12,400"`).

## A good summary page

1. `CardHeader(title, subtitle)` with the finding, not just a topic ("Orders grew 12% in Q2", subtitle = period and scope).
2. `OverviewCardBlock` with 3 to 4 KPIs (`OverviewCardItem(null, Text(...), MetricIndicatorInline(...))`).
3. One chart that shows the main comparison or trend (`BarChart`, `LineChart`, `PieChart`).
4. One `Table` of the top rows (5 to 10), not the whole dataset.
5. A short `TextContent` insight: what stands out and what to do next.

```
root = Card([header, kpis, chart, table, insight])
header = CardHeader("Orders grew 12% in Q2", "Jan to Jun, all regions")
kpis = OverviewCardBlock([
  OverviewCardItem(null, Text("text", "Orders", "H1 total"), MetricIndicatorInline("1,240", null, {direction: "up", value: 12})),
  OverviewCardItem(null, Text("text", "Revenue", "H1 total"), MetricIndicatorInline("86.4M", null, {direction: "up", value: 8}))
])
chart = BarChart(months.m, [Series("North", months.north), Series("South", months.south)], "grouped")
table = Table([Col("Region", top.region), Col("Orders", top.orders, "number")])
insight = TextContent("North drives most of the growth; South is flat since March.")
months = [{m: "Jan", north: 90, south: 70}, {m: "Feb", north: 110, south: 72}]
top = [{region: "North", orders: 640}, {region: "South", orders: 420}]
```

## Components

Arguments are positional. `?` = optional. `$binding<T>` props take a `$var`. `ActionExpression` = one `@step` or `Action([...])`.

### Content
CardHeader(title?: string, subtitle?: string)
TextContent(text: string, size?: "small"|"default"|"large"|"small-heavy"|"large-heavy") (markdown supported)
MarkDownRenderer(textMarkdown: string, variant?: "clear"|"card"|"sunk")
Callout(variant: "info"|"warning"|"error"|"success"|"neutral", title: string, description: string)
TextCallout(variant?: "neutral"|"info"|"warning"|"success"|"danger", title?: string, description?: string)
Image(alt: string, src?: string); ImageBlock(src: string, alt?: string); ImageGallery(images: {src, alt?, details?}[])
CodeBlock(language: string, codeString: string)
Separator(orientation?: "horizontal"|"vertical")
InlineHeader(heading: string, description?: string)

### Tables
Table(columns: Col[]); Col(label: string, data: any, type?: "string"|"number"|"action"), e.g. `Col("Amount", rows.amount, "number")`

### Charts
BarChart(labels: string[], series: Series[], variant?: "grouped"|"stacked", xLabel?, yLabel?, height?: number)
LineChart(labels, series, variant?: "linear"|"natural"|"step", xLabel?, yLabel?, height?)
AreaChart(labels, series, variant?: "linear"|"natural"|"step", xLabel?, yLabel?, height?)
RadarChart(labels, series); HorizontalBarChart(labels, series, variant?: "grouped"|"stacked", xLabel?, yLabel?)
Series(category: string, values: number[])
PieChart(labels: string[], values: number[], variant?: "pie"|"donut", appearance?: "circular"|"semiCircular")
RadialChart(labels, values); SingleStackedBarChart(labels, values)
ScatterChart(datasets: ScatterSeries[], xLabel?, yLabel?); ScatterSeries(name: string, points: Point[]); Point(x: number, y: number, z?: number)

### Forms (only for filters bound to `$vars`)
Form(name: string, buttons: Buttons, fields?: FormControl[]): buttons required, never nest a Form
FormControl(label: string, input: Input|TextArea|Select|DatePicker|Slider|CheckBoxGroup|RadioGroup|Chips|OptionCards, hint?: string)
Input(name, placeholder?, type?: "text"|"email"|"number"|"url", rules?, value?: $binding<string>)
Select(name, items: SelectItem[], placeholder?, rules?, value?: $binding<string>, size?: "small"|"medium"|"large"); SelectItem(value: string, label: string)
Chips(name, type?: "single"|"multiple", items?: ChipItem[], rules?, defaultValue?); ChipItem(value: string, label: string, icon?, disabled?)
Slider(name, variant: "continuous"|"discrete", min: number, max: number, step?, defaultValue?: number[], label?, rules?, value?: $binding<number[]>)
Also: TextArea, DatePicker, CheckBoxGroup/CheckBoxItem, RadioGroup/RadioItem, SwitchGroup/SwitchItem, OptionCards/OptionCard. Define each FormControl as its own statement.

### Buttons and icons
Button(label: string, action: ActionExpression, variant?: "primary"|"secondary"|"tertiary", type?: "normal"|"destructive", size?: "extra-small"|"small"|"medium"|"large")
Buttons(buttons: Button[], direction?: "row"|"column")
Icon(name: string): lucide icon, kebab-case (e.g. "circle-check"); IconButton(name: string, icon: Icon, action: ActionExpression, variant?, size?, shape?: "square"|"circle")

### Lists, sections, layout
ListBlock(items: ListItem[], variant?: "number"|"image", size?: "default"|"small"); ListItem(title: string, subtitle?: string, image?: {src, alt}, actionLabel?, action?)
SectionBlock(sections: SectionItem[], isFoldable?: boolean); SectionItem(value: string, trigger: string, content: Block[])
Tabs(items: TabItem[]); TabItem(value: string, trigger: string, content: Block[])
Accordion(items: AccordionItem[]); AccordionItem(value: string, trigger: string, content: Block[])
Steps(items: StepsItem[]); StepsItem(title: string, details: string)
Carousel(children: Block[][], variant?: "card"|"sunk"): every slide has the same structure
`Block` = TextContent, MarkDownRenderer, CardHeader, Callout, TextCallout, CodeBlock, Image, ImageBlock, ImageGallery, Separator, any chart, Table, TagBlock, Form, Buttons, IconButton, Steps, InlineHeader, EntityList, the *CardBlock components, ListBlock, Tabs (not inside TabItem), Accordion (not inside AccordionItem). SectionBlock, Tabs and Carousel are allowed directly in Card.

### Data display
TagBlock(tags: string[], size?: "sm"|"md"|"lg"); Tag(text: string, icon?: Icon, size?, variant?: "neutral"|"info"|"success"|"warning"|"danger")
EntityList(rows?: {left, right, rightVariant?: "text"|"number"}[], size?: "small"|"default", header?: {left, right, rightVariant?}, footer?: {left, right, rightVariant?})

### Card grids (every item in a block has the same structure)
SnippetCardBlock(items: SnippetCardItem[]); SnippetCardItem(id?: string, lhs: IconText|ImageText, rhs?: Text|BoldText): key/value facts
OverviewCardBlock(items: OverviewCardItem[], layout?: "grid"|"carousel"); OverviewCardItem(id?: string, top: IconText|ImageText|Text, bottom?: MetricIndicatorInline): KPIs
ContextCardBlock(items: ContextCardItem[]); ContextCardItem(id?: string, title: string|Tag, body?: string, bgColor?: "gray")
CompositeCardBlock(items: CompositeCardItem[]); CompositeCardItem(id?: string, header?: IconText|ImageText|Text, body?: (Text|BoldText|MetricIndicatorInline|IconText|AreaChart|BarChart|LineChart|ListBlock|TagBlock|EntityList)[], footer?: {price?: BoldText, button?: Button})
Inline blocks, only INSIDE card items:
Text(variant?: "text"|"number", value: string, subtext?, subtextVariant?: "text"|"number"|"metric", size?: "xs"|"sm"|"md"|"lg"); BoldText(same arguments)
IconText(icon: Icon, iconVariant?: "neutral"|"info"|"success"|"warning"|"danger"|"inverted"|"filled"|"soft", iconSize?, title: string, subtitle?, bold?, layout?: "horizontal"|"vertical")
MetricIndicatorInline(value: string, subtext?: string, trend?: {direction: "up"|"down", value: number})

### Root
Card(children: (Block | SectionBlock | Tabs | Carousel)[], sources?: {url?, title, sourceName}[])

---
Rendered with OpenUI (MIT License, https://github.com/thesysdev/openui).
