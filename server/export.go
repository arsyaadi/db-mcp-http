package main

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const xlsxMIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

// export runs q with the export cap and returns a summary for the model plus the .xlsx as an embedded resource
// (the bridge saves the file and strips it before the model sees it).
func export(ctx context.Context, q string) (*mcp.CallToolResult, error) {
	cols, types, rows, total, err := fetch(ctx, q, exportRows+1, exportRows)
	if err != nil {
		return nil, err
	}
	rows = redact(cols, rows)
	file, err := xlsx(cols, types, rows)
	if err != nil {
		return nil, err
	}
	sample := rows
	if len(sample) > 5 {
		sample = sample[:5]
	}
	var b strings.Builder
	e := json.NewEncoder(&b)
	e.SetEscapeHTML(false)
	e.Encode(sample)
	kept := min(total, exportRows)
	s := fmt.Sprintf("Exported %d rows to an Excel file.\nColumns: %s\nFirst %d rows: %s", kept, strings.Join(cols, ", "), len(sample), strings.TrimSuffix(b.String(), "\n"))
	if total > exportRows {
		s += fmt.Sprintf("\n(more than %d rows, only the first %d exported; narrow the query)", exportRows, exportRows)
	}
	s += "\n\nThe file is saved on the user's computer and its path follows this summary. You did NOT see the data, only this summary; for numbers use query with aggregation." + note
	return &mcp.CallToolResult{Content: []mcp.Content{
		&mcp.TextContent{Text: s},
		&mcp.EmbeddedResource{Resource: &mcp.ResourceContents{URI: "file:///" + getenv("MCP_NAME", "db-mcp") + ".xlsx", MIMEType: xlsxMIME, Blob: file}},
	}}, nil
}

var (
	numericType = map[string]bool{"INT": true, "TINYINT": true, "SMALLINT": true, "MEDIUMINT": true, "BIGINT": true,
		"UNSIGNED INT": true, "UNSIGNED TINYINT": true, "UNSIGNED SMALLINT": true, "UNSIGNED MEDIUMINT": true, "UNSIGNED BIGINT": true,
		"DECIMAL": true, "FLOAT": true, "DOUBLE": true, "YEAR": true}
	reNumber = regexp.MustCompile(`^-?\d+(\.\d+)?([eE][+-]?\d+)?$`)
)

// numText returns the cell value as a number literal, or "" when it must be a text cell:
// non-numeric column, not a plain number, or an integer/decimal string with more than 15 significant digits (Excel's float precision; IDs and huge numbers stay exact as text). float64 values are always numbers.
func numText(typ string, v any) string {
	if !numericType[typ] {
		return ""
	}
	var s string
	isFloat := false
	switch x := v.(type) {
	case int64:
		s = strconv.FormatInt(x, 10)
	case float64:
		s = strconv.FormatFloat(x, 'g', -1, 64)
		isFloat = true // a real double is a number whatever its digit count (Excel keeps 15)
	case string:
		s = x
	default:
		return ""
	}
	if !reNumber.MatchString(s) {
		return ""
	}
	if isFloat {
		return s
	}
	m, _, _ := strings.Cut(strings.ToLower(s), "e")
	m = strings.TrimLeft(strings.NewReplacer("-", "", ".", "").Replace(m), "0")
	if len(m) > 15 {
		return ""
	}
	return s
}

func colRef(i int) string { // 0 -> A, 26 -> AA
	s := ""
	for i++; i > 0; i = (i - 1) / 26 {
		s = string(rune('A'+(i-1)%26)) + s
	}
	return s
}

func xmlText(s string) string {
	var b strings.Builder
	xml.EscapeText(&b, []byte(s)) // also replaces characters invalid in XML
	return b.String()
}

// xlsx builds a one-sheet workbook: header row of column names, then the rows.
// Strings are inline (no sharedStrings/styles parts); numbers only where numText allows.
// ponytail: dates stay text (a real date cell needs a styles part); cells cut at Excel's 32767-char limit (Excel refuses the file otherwise). Add styles.xml for dates/widths if staff ask.
func xlsx(cols, types []string, rows [][]any) ([]byte, error) {
	var sh bytes.Buffer
	sh.WriteString(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>`)
	str := func(ref, s string) {
		if len(s) > 32767 {
			if r := []rune(s); len(r) > 32767 {
				s = string(r[:32767])
			}
		}
		fmt.Fprintf(&sh, `<c r="%s" t="inlineStr"><is><t xml:space="preserve">%s</t></is></c>`, ref, xmlText(s))
	}
	sh.WriteString(`<row r="1">`)
	for i, c := range cols {
		str(colRef(i)+"1", c)
	}
	sh.WriteString(`</row>`)
	for n, r := range rows {
		fmt.Fprintf(&sh, `<row r="%d">`, n+2)
		for i, v := range r {
			ref := colRef(i) + strconv.Itoa(n+2)
			if v == nil {
				continue
			}
			if num := numText(types[i], v); num != "" {
				fmt.Fprintf(&sh, `<c r="%s"><v>%s</v></c>`, ref, num)
			} else {
				str(ref, fmt.Sprint(v))
			}
		}
		sh.WriteString(`</row>`)
	}
	sh.WriteString(`</sheetData></worksheet>`)

	const hdr = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
	parts := []struct{ name, body string }{
		{"[Content_Types].xml", hdr + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`},
		{"_rels/.rels", hdr + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`},
		{"xl/workbook.xml", hdr + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`},
		{"xl/_rels/workbook.xml.rels", hdr + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`},
		{"xl/worksheets/sheet1.xml", sh.String()},
	}
	var out bytes.Buffer
	zw := zip.NewWriter(&out)
	for _, p := range parts {
		w, err := zw.Create(p.name)
		if err != nil {
			return nil, err
		}
		if _, err := w.Write([]byte(p.body)); err != nil {
			return nil, err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}
