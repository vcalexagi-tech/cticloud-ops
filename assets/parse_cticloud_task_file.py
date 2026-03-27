#!/usr/bin/env python3

import argparse
import csv
import json
import shutil
import sys
import tempfile
import zipfile
from datetime import date, datetime
from pathlib import Path

try:
    from openpyxl import load_workbook
except Exception:
    load_workbook = None


TEL_KEYWORDS = ("电话号码", "手机号码", "手机号", "联系电话", "电话", "tel", "phone")
BACKUP_KEYWORDS = ("备份号码", "备用号码", "backup")
PRIORITY_KEYWORDS = ("优先级", "priority")
CLID_KEYWORDS = ("外显号码", "外显", "clid")


def fail(message):
    print(json.dumps({"ok": False, "error": message}, ensure_ascii=False))
    sys.exit(1)


def normalize_header(value):
    if value is None:
        return ""
    text = str(value).strip().lower()
    for ch in (" ", "\n", "\t", "（", "）", "(", ")", "_", "-", "：", ":"):
        text = text.replace(ch, "")
    return text


def is_blank(value):
    return value is None or (isinstance(value, str) and value.strip() == "")


def stringify_value(value):
    if value is None:
        return None
    if isinstance(value, datetime):
        if (
            value.hour == 0
            and value.minute == 0
            and value.second == 0
            and value.microsecond == 0
        ):
            return value.date().isoformat()
        return value.isoformat(timespec="seconds")
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        if value.is_integer():
            return str(int(value))
        return str(value)
    text = str(value).strip()
    return text or None


def property_value(value):
    if value is None:
        return None
    if isinstance(value, datetime):
        if (
            value.hour == 0
            and value.minute == 0
            and value.second == 0
            and value.microsecond == 0
        ):
            return value.date().isoformat()
        return value.isoformat(timespec="seconds")
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, bool):
        return value
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        if value.is_integer():
            return int(value)
        return value
    text = str(value).strip()
    return text or None


def int_value(value):
    if value is None:
        return None
    if isinstance(value, bool):
        return int(value)
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        return int(value)
    text = str(value).strip()
    if not text:
        return None
    return int(float(text))


def load_csv_rows(path):
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.reader(handle)
        return [list(row) for row in reader]


def load_workbook_rows(path, sheet_name=None, sheet_index=0):
    if load_workbook is None:
        fail(
            "Spreadsheet parsing requires openpyxl for xlsx-like files. Install openpyxl or convert the file to csv.",
        )

    with tempfile.TemporaryDirectory() as temp_dir:
        temp_path = Path(temp_dir) / "task-file.xlsx"
        shutil.copyfile(path, temp_path)
        workbook = load_workbook(temp_path, data_only=True)
        if sheet_name:
            if sheet_name not in workbook.sheetnames:
                fail(f'Sheet "{sheet_name}" not found. Available sheets: {workbook.sheetnames}')
            worksheet = workbook[sheet_name]
        else:
            if sheet_index < 0 or sheet_index >= len(workbook.sheetnames):
                fail(
                    f"sheetIndex {sheet_index} is out of range. Available sheet count: {len(workbook.sheetnames)}",
                )
            worksheet = workbook[workbook.sheetnames[sheet_index]]

        rows = [list(row) for row in worksheet.iter_rows(values_only=True)]
        return worksheet.title, rows


def load_rows(path, sheet_name=None, sheet_index=0):
    suffix = path.suffix.lower()
    if suffix == ".csv":
        return "csv", load_csv_rows(path)
    if zipfile.is_zipfile(path):
        return load_workbook_rows(path, sheet_name=sheet_name, sheet_index=sheet_index)
    fail(
        "Unsupported spreadsheet format. Please use csv, xlsx, or an xlsx-format file even if the suffix is .xls.",
    )


def find_column(headers, explicit_name, match_keywords, exclude_keywords=()):
    normalized_headers = [normalize_header(header) for header in headers]
    if explicit_name:
        explicit_normalized = normalize_header(explicit_name)
        for index, header in enumerate(normalized_headers):
            if header == explicit_normalized:
                return index
        for index, header in enumerate(normalized_headers):
            if explicit_normalized and explicit_normalized in header:
                return index
        fail(f'Column "{explicit_name}" not found in spreadsheet headers.')

    for index, header in enumerate(normalized_headers):
        if not header:
            continue
        if any(keyword in header for keyword in exclude_keywords):
            continue
        if any(keyword in header for keyword in match_keywords):
            return index
    return None


def build_task_tel_list(
    rows,
    headers,
    tel_column=None,
    priority_column=None,
    clid_column=None,
    backup_column=None,
    property_columns=None,
):
    tel_index = find_column(headers, tel_column, TEL_KEYWORDS, exclude_keywords=BACKUP_KEYWORDS)
    if tel_index is None:
        fail("Could not find a phone number column.")

    priority_index = find_column(headers, priority_column, PRIORITY_KEYWORDS)
    clid_index = find_column(headers, clid_column, CLID_KEYWORDS)
    backup_index = find_column(headers, backup_column, BACKUP_KEYWORDS)

    if property_columns:
        property_indexes = []
        for name in property_columns:
            property_indexes.append(find_column(headers, name, (normalize_header(name),)))
    else:
        excluded_indexes = {index for index in (tel_index, priority_index, clid_index, backup_index) if index is not None}
        property_indexes = [
            index
            for index, header in enumerate(headers)
            if index not in excluded_indexes and not is_blank(header)
        ]

    task_tel_list = []
    skipped_rows = 0
    for row in rows:
        if tel_index >= len(row):
            skipped_rows += 1
            continue

        tel = stringify_value(row[tel_index])
        if not tel:
            skipped_rows += 1
            continue

        entry = {"tel": tel}

        if priority_index is not None and priority_index < len(row):
            value = int_value(row[priority_index])
            if value is not None:
                entry["priority"] = value

        if clid_index is not None and clid_index < len(row):
            value = stringify_value(row[clid_index])
            if value is not None:
                entry["clid"] = value

        if backup_index is not None and backup_index < len(row):
            value = stringify_value(row[backup_index])
            if value is not None:
                entry["backupTels"] = value

        properties = {}
        for index in property_indexes:
            if index >= len(row):
                continue
            key = str(headers[index]).strip()
            if not key:
                continue
            value = property_value(row[index])
            if value is None:
                continue
            properties[key] = value

        if properties:
            entry["property"] = properties

        task_tel_list.append(entry)

    return task_tel_list, skipped_rows


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--file", required=True)
    parser.add_argument("--sheet-name")
    parser.add_argument("--sheet-index", type=int, default=0)
    parser.add_argument("--header-row", type=int, default=1)
    parser.add_argument("--tel-column")
    parser.add_argument("--priority-column")
    parser.add_argument("--clid-column")
    parser.add_argument("--backup-tels-column")
    parser.add_argument("--property-columns")
    args = parser.parse_args()

    file_path = Path(args.file).expanduser()
    if not file_path.exists():
        fail(f"Spreadsheet file not found: {file_path}")

    sheet_name, rows = load_rows(file_path, sheet_name=args.sheet_name, sheet_index=args.sheet_index)
    if not rows:
        fail("Spreadsheet is empty.")

    header_index = max(args.header_row - 1, 0)
    if header_index >= len(rows):
        fail(f"headerRow {args.header_row} is out of range.")

    headers = rows[header_index]
    data_rows = rows[header_index + 1 :]
    property_columns = None
    if args.property_columns:
        property_columns = [item.strip() for item in args.property_columns.split(",") if item.strip()]

    task_tel_list, skipped_rows = build_task_tel_list(
        data_rows,
        headers,
        tel_column=args.tel_column,
        priority_column=args.priority_column,
        clid_column=args.clid_column,
        backup_column=args.backup_tels_column,
        property_columns=property_columns,
    )

    if not task_tel_list:
        fail("No valid phone rows found in spreadsheet.")

    print(
        json.dumps(
            {
                "ok": True,
                "sheetName": sheet_name,
                "headerRow": args.header_row,
                "taskTelList": task_tel_list,
                "rowCount": len(task_tel_list),
                "skippedRows": skipped_rows,
                "headers": ["" if header is None else str(header) for header in headers],
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
