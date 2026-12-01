package main

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"io"
	"strings"
	"testing"
)

func TestNumText(t *testing.T) {
	for _, c := range []struct {
		typ  string
		v    any
		want string
	}{
		{"BIGINT", "123456789012345", "123456789012345"},
		{"BIGINT", "1234567890123456", ""},
		{"DECIMAL", "-0.000123456789012345", "-0.000123456789012345"},
		{"DECIMAL", "0.1234567890123456", ""},
		{"INT", "007", "007"},
		{"DECIMAL", "1.5e10", "1.5e10"},
		{"DOUBLE", 0.30000000000000004, "0.30000000000000004"},
		{"DOUBLE", 106.82715329999999, "106.82715329999999"},
		{"FLOAT", 1.5, "1.5"},
		{"UNSIGNED BIGINT", "7", "7"},
		{"INT", int64(-42), "-42"},
		{"INT", "abc", ""},
		{"VARCHAR", "123", ""},
		{"INT", true, ""},
	} {
		if got := numText(c.typ, c.v); got != c.want {
			t.Errorf("numText(%s, %v) = %q, want %q", c.typ, c.v, got, c.want)
		}
	}
}

func TestXlsxLongCell(t *testing.T) {
	b, err := xlsx([]string{"c"}, []string{"TEXT"}, [][]any{{strings.Repeat("é", 40000)}})
	if err != nil {
		t.Fatal(err)
	}
	zr, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range zr.File {
		if f.Name != "xl/worksheets/sheet1.xml" {
			continue
		}
		rc, _ := f.Open()
		d, _ := io.ReadAll(rc)
		rc.Close()
		if n := strings.Count(string(d), "é"); n != 32767 {
			t.Errorf("cell has %d chars, want 32767", n)
		}
	}
}

func TestXlsx(t *testing.T) {
	cols := []string{"id", "price", "big", "day", "name", "gone"}
	types := []string{"INT", "DECIMAL", "BIGINT", "DATE", "VARCHAR", "VARCHAR"}
	rows := [][]any{{int64(7), "1500000.00", "12345678901234567890", "2026-01-02", "a<&>\x01b", nil}}
	b, err := xlsx(cols, types, rows)
	if err != nil {
		t.Fatal(err)
	}
	zr, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil {
		t.Fatal(err)
	}
	files := map[string]string{}
	for _, f := range zr.File {
		rc, _ := f.Open()
		d, _ := io.ReadAll(rc)
		rc.Close()
		files[f.Name] = string(d)
	}
	for _, n := range []string{"[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/worksheets/sheet1.xml"} {
		if files[n] == "" {
			t.Errorf("missing part %s", n)
		}
	}
	sheet := files["xl/worksheets/sheet1.xml"]
	d := xml.NewDecoder(strings.NewReader(sheet))
	for {
		if _, err := d.Token(); err == io.EOF {
			break
		} else if err != nil {
			t.Fatalf("sheet XML: %v", err)
		}
	}
	for _, want := range []string{
		`<c r="A2"><v>7</v></c>`,
		`<c r="B2"><v>1500000.00</v></c>`,
		`<c r="C2" t="inlineStr"><is><t xml:space="preserve">12345678901234567890</t>`,
		`<c r="D2" t="inlineStr"><is><t xml:space="preserve">2026-01-02</t>`,
		"a&lt;&amp;&gt;\uFFFDb",
		`<c r="A1" t="inlineStr">`,
	} {
		if !strings.Contains(sheet, want) {
			t.Errorf("sheet lacks %q:\n%s", want, sheet)
		}
	}
	if strings.Contains(sheet, `r="F2"`) {
		t.Error("nil cell written")
	}
	if colRef(0) != "A" || colRef(25) != "Z" || colRef(26) != "AA" || colRef(701) != "ZZ" || colRef(702) != "AAA" {
		t.Error("colRef")
	}
}
