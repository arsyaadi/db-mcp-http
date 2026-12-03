# openuiChatLibrary component spec (browser-bundle 0.2.2)

Generated from `openuiChatLibrary.prompt()` of `@openuidev/browser-bundle@0.2.2`. Root is `Card`.
Arguments are POSITIONAL. `?` = optional (omit from the end, `null` to skip one in the middle).
`$binding<T>` props take a `$var` for two-way binding. `ActionExpression` = one `@step` or `Action([...])`.

## Content
CardHeader(title?: string, subtitle?: string)
TextContent(text: string, size?: "small"|"default"|"large"|"small-heavy"|"large-heavy") — markdown supported
MarkDownRenderer(textMarkdown: string, variant?: "clear"|"card"|"sunk")
Callout(variant: "info"|"warning"|"error"|"success"|"neutral", title: string, description: string, visible?: $binding<boolean>) — auto-dismisses after 3s when `visible` is bound
TextCallout(variant?: "neutral"|"info"|"warning"|"success"|"danger", title?: string, description?: string)
Image(alt: string, src?: string)
ImageBlock(src: string, alt?: string)
ImageGallery(images: {src, alt?, details?}[])
CodeBlock(language: string, codeString: string)
Separator(orientation?: "horizontal"|"vertical", decorative?: boolean)
InlineHeader(heading: string, description?: string) — compact heading inside a card
- `Card(children, sources?)`: sources `[{title, sourceName, url}]` render a Sources strip; cite in TextContent as [1], [2].

## Tables
Table(columns: Col[]) — column-oriented
Col(label: string, data: any, type?: "string"|"number"|"action") — e.g. `Col("Amount", rows.amount, "number")`
EditableTable(name?: string, columns?: {type: "text"|"number"|"date-single"|"select"|"url", key?, header?, width?, options?: {value, label}[]}[], data?: {id: string, values: (string|number)[]}[])

## Charts (2D)
BarChart(labels: string[], series: Series[], variant?: "grouped"|"stacked", xLabel?, yLabel?, height?: number)
LineChart(labels: string[], series: Series[], variant?: "linear"|"natural"|"step", xLabel?, yLabel?, height?)
AreaChart(labels: string[], series: Series[], variant?: "linear"|"natural"|"step", xLabel?, yLabel?, height?)
RadarChart(labels: string[], series: Series[])
HorizontalBarChart(labels: string[], series: Series[], variant?: "grouped"|"stacked", xLabel?, yLabel?)
Series(category: string, values: number[])

## Charts (1D)
PieChart(labels: string[], values: number[], variant?: "pie"|"donut", appearance?: "circular"|"semiCircular")
RadialChart(labels: string[], values: number[])
SingleStackedBarChart(labels: string[], values: number[])
Slice(category: string, value: number)

## Charts (Scatter)
ScatterChart(datasets: ScatterSeries[], xLabel?, yLabel?)
ScatterSeries(name: string, points: Point[])
Point(x: number, y: number, z?: number)

## Forms
`rules` = `{required?, email?, url?, numeric?, min?, max?, minLength?, maxLength?, pattern?}`
Form(name: string, buttons: Buttons, fields?: FormControl[]) — buttons REQUIRED; never nest Form in Form
FormControl(label: string, input: Input|TextArea|Select|DatePicker|Slider|CheckBoxGroup|RadioGroup|Chips|OptionCards, hint?: string)
Label(text: string)
Input(name, placeholder?, type?: "text"|"email"|"password"|"number"|"url", rules?, value?: $binding<string>)
TextArea(name, placeholder?, rows?: number, rules?, value?: $binding<string>)
Select(name, items: SelectItem[], placeholder?, rules?, value?: $binding<string>, size?: "small"|"medium"|"large")
SelectItem(value: string, label: string)
DatePicker(name, mode?: "single"|"range", rules?, value?: $binding<any>)
Slider(name, variant: "continuous"|"discrete", min: number, max: number, step?, defaultValue?: number[], label?, rules?, value?: $binding<number[]>)
CheckBoxGroup(name, items: CheckBoxItem[], rules?, value?: $binding<Record<string, boolean>>)
CheckBoxItem(label: string, description: string, name: string, defaultChecked?: boolean)
RadioGroup(name, items: RadioItem[], defaultValue?: string, rules?, value?: $binding<string>)
RadioItem(label: string, description: string, value: string)
SwitchGroup(name, items: SwitchItem[], variant?: "clear"|"card"|"sunk", value?: $binding<Record<string, boolean>>)
SwitchItem(label?, description?, name: string, defaultChecked?: boolean)
Chips(name, type?: "single"|"multiple", items?: ChipItem[], rules?, defaultValue?: string|string[])
ChipItem(value: string, label: string, icon?: Icon, disabled?: boolean)
OptionCards(name, type?: "single"|"multiple", items?: OptionCard[], rules?, defaultValue?: string|string[])
OptionCard(value: string, title: string, subtitle?: string, topContent?: Icon|Image, disabled?: boolean)
- Define each FormControl as its own reference. The renderer shows validation errors itself.

## Buttons
Button(label: string, action?: ActionExpression, variant?: "primary"|"secondary"|"tertiary", type?: "normal"|"destructive", size?: "extra-small"|"small"|"medium"|"large")
Buttons(buttons: Button[], direction?: "row"|"column")
Icon(name: string, category?: string) — lucide icon, kebab-case (e.g. "circle-check")
IconButton(name: string, icon: Icon, action?: ActionExpression, variant?, size?, shape?: "square"|"circle")

## Lists & Follow-ups
ListBlock(items: ListItem[], variant?: "number"|"image", size?: "default"|"small")
ListItem(title: string, subtitle?: string, image?: {src, alt}, actionLabel?: string, action?: ActionExpression) — clickable only with an action
FollowUpBlock(items: FollowUpItem[]) / FollowUpItem(text: string) — chat-only (sends text to an assistant); AVOID in artifacts

## Sections & Layout
SectionBlock(sections: SectionItem[], isFoldable?: boolean)
SectionItem(value: string, trigger: string, content: Block[])
Tabs(items: TabItem[]) / TabItem(value: string, trigger: string, content: Block[])
Accordion(items: AccordionItem[]) / AccordionItem(value: string, trigger: string, content: Block[])
Steps(items: StepsItem[]) / StepsItem(title: string, details: string)
Carousel(children: Block[][], variant?: "card"|"sunk") — every slide must have the same structure
- `Block` = any of: TextContent, MarkDownRenderer, CardHeader, Callout, TextCallout, CodeBlock, Image, ImageBlock, ImageGallery, Separator, all charts, Table, TagBlock, Form, Buttons, IconButton, Steps, InlineHeader, EntityList, EditableTable, the *CardBlock components, ListBlock, Tabs (not inside TabItem), Accordion (not inside AccordionItem). SectionBlock/Tabs/Carousel are allowed directly in Card.

## Data display
TagBlock(tags: string[], size?: "sm"|"md"|"lg")
Tag(text: string, icon?: Icon, size?: "sm"|"md"|"lg", variant?: "neutral"|"info"|"success"|"warning"|"danger")
EntityList(rows?: {left, right, rightVariant?: "text"|"number"}[], size?: "small"|"default", header?: {left, right, rightVariant?}, footer?: {left, right, rightVariant?})

## Cards (grids of items; every item in a block must have the same structure)
SnippetCardBlock(items: SnippetCardItem[], layout?: "grid", responsive?: boolean, action?, gap?)
SnippetCardItem(id?: string, lhs: IconText|ImageText, rhs?: Text|BoldText) — key/value facts
OverviewCardBlock(items: OverviewCardItem[], layout?: "grid"|"carousel", responsive?, action?, gap?)
OverviewCardItem(id?: string, top: IconText|ImageText|Text, bottom?: MetricIndicatorInline) — KPIs
ContextCardBlock(items: ContextCardItem[], layout?, responsive?, action?, gap?)
ContextCardItem(id?: string, title: string|Tag, body?: string, bgColor?: "gray", bgImageSrc?: string, bgImageAlt?: string)
CompositeCardBlock(items: CompositeCardItem[], layout?, responsive?, action?, gap?)
CompositeCardItem(id?: string, header?: IconText|ImageText|ImageTextLarge|Text|Image, body?: (Text|BoldText|MetricIndicatorInline|IconText|Image|AreaChart|BarChart|LineChart|ListBlock|TagBlock|EntityList)[], footer?: {price?: BoldText|MetricIndicatorWithStrikethrough, button?: Button})
VisualCardBlock(items: VisualCardItem[], layout?, responsive?, action?, gap?)
VisualCardItem(body: BoldText, id?: string, bgImageSrc?: string, tag?: Tag, bgImageAlt?: string)
Inline building blocks (only INSIDE card items, never directly in root Card):
Text(variant?: "text"|"number", value: string, subtext?, subtextVariant?: "text"|"number"|"metric", size?: "xs"|"sm"|"md"|"lg")
BoldText(same args as Text)
IconText(icon: Icon, iconVariant?: "neutral"|"info"|"success"|"warning"|"danger"|"inverted"|"filled"|"soft", iconSize?, title: string, subtitle?, bold?, layout?: "horizontal"|"vertical")
ImageText(src: string, alt?, title: string, subtitle?, bold?, layout?, imageSize?: number)
ImageTextLarge(src: string, alt?, title: string, subtitle?, bold?)
MetricIndicatorInline(value: string, subtext?: string, trend?: {direction: "up"|"down", value: number})
MetricIndicatorWithStrikethrough(value: string, subtext?, previousValue?: string, trend?)

## Root
Card(children: (Block | SectionBlock | Tabs | Carousel)[], sources?: {url?, title, sourceName}[])
