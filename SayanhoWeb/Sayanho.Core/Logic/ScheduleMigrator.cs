using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using ClosedXML.Excel;
using Microsoft.Data.Sqlite;

namespace Sayanho.Core.Logic
{
    public static class ScheduleMigrator
    {
        public static void ConvertExcelToDatabase(string excelPath, string dbPath, string? password)
        {
            if (string.IsNullOrWhiteSpace(excelPath) || !File.Exists(excelPath))
            {
                throw new FileNotFoundException($"Source Excel schedule not found: {excelPath}", excelPath);
            }

            // Create target directory and write atomically via a staging database file so an
            // unexpected migration failure never destroys the previous working schedule.db.
            Directory.CreateDirectory(Path.GetDirectoryName(dbPath) ?? ".");
            string stagingPath = $"{dbPath}.{Guid.NewGuid():N}.tmp";

            SQLitePCL.Batteries_V2.Init();
            try
            {
                {
                    var cs = new SqliteConnectionStringBuilder { DataSource = stagingPath, Mode = SqliteOpenMode.ReadWriteCreate };
                    using var conn = new SqliteConnection(cs.ToString());
                    conn.Open();
                    // No encryption - plain SQLite database

                    using var wb = new XLWorkbook(excelPath);
                    using var tx = conn.BeginTransaction();

                    // Build Index table from "index" sheet (Item -> Sheet + Chapter + PriorityTaxBasis + Source)
                    var indexSheet = wb.Worksheets.FirstOrDefault(ws => string.Equals(ws.Name, "index", StringComparison.OrdinalIgnoreCase));
                    if (indexSheet == null) throw new InvalidOperationException("index sheet not found in Excel.");

                    ExecNonQuery(conn, "DROP TABLE IF EXISTS \"Index\"");
                    ExecNonQuery(conn,
                        "CREATE TABLE \"Index\"(" +
                        "\"Item\" TEXT PRIMARY KEY, " +
                        "\"Sheet\" TEXT, " +
                        "\"Chapter\" TEXT, " +
                        "\"PriorityTaxBasis\" TEXT, " +
                        "\"Source\" TEXT)");

                    var indexUsed = indexSheet.RangeUsed();
                    if (indexUsed != null)
                    {
                        foreach (var row in indexUsed.RowsUsed().Skip(1)) // skip header
                        {
                            string item = ReadCellString(row.Cell(1));
                            string sheet = ReadCellString(row.Cell(2));
                            if (string.IsNullOrWhiteSpace(item) || string.IsNullOrWhiteSpace(sheet)) continue;

                            string chapter = ReadCellString(row.Cell(3));
                            string priorityTaxBasis = ReadCellString(row.Cell(4));
                            string source = ReadCellString(row.Cell(5));

                            using var cmd = conn.CreateCommand();
                            cmd.CommandText = "INSERT INTO \"Index\"(\"Item\", \"Sheet\", \"Chapter\", \"PriorityTaxBasis\", \"Source\") VALUES($i,$s,$c,$p,$src)";
                            cmd.Parameters.AddWithValue("$i", item);
                            cmd.Parameters.AddWithValue("$s", sheet);
                            cmd.Parameters.AddWithValue("$c", chapter);
                            cmd.Parameters.AddWithValue("$p", priorityTaxBasis);
                            cmd.Parameters.AddWithValue("$src", source);
                            cmd.ExecuteNonQuery();
                        }
                    }

                    // Create per-sheet tables from Index and insert data
                    var sheetNames = (indexUsed?.RowsUsed().Skip(1) ?? Enumerable.Empty<IXLRangeRow>())
                        .Select(r => ReadCellString(r.Cell(2)))
                        .Where(n => !string.IsNullOrWhiteSpace(n))
                        .Distinct(StringComparer.OrdinalIgnoreCase)
                        .ToList();

                    foreach (var name in sheetNames)
                    {
                        var sheet = wb.Worksheets.FirstOrDefault(ws => string.Equals(ws.Name, name, StringComparison.OrdinalIgnoreCase));
                        if (sheet == null) continue;
                        MigrateWorksheetToTable(conn, sheet, name);
                    }

                    // Explicitly migrate CPWD_Settings_DAR worksheet if present
                    var settingsSheet = wb.Worksheets.FirstOrDefault(ws => string.Equals(ws.Name, "CPWD_Settings_DAR", StringComparison.OrdinalIgnoreCase));
                    if (settingsSheet != null)
                    {
                        MigrateWorksheetToTable(conn, settingsSheet, "CPWD_Settings_DAR");
                    }

                    tx.Commit();
                    using (var cmd = conn.CreateCommand()) { cmd.CommandText = "VACUUM"; cmd.ExecuteNonQuery(); }
                }

                SqliteConnection.ClearAllPools();
                File.Move(stagingPath, dbPath, overwrite: true);
            }
            catch
            {
                try { if (File.Exists(stagingPath)) File.Delete(stagingPath); } catch { }
                throw;
            }
        }

        private static void MigrateWorksheetToTable(SqliteConnection conn, IXLWorksheet sheet, string tableName)
        {
            var used = sheet.RangeUsed();
            if (used == null) return;

            var headerRow = used.FirstRowUsed();
            var headerCols = headerRow.CellsUsed()
                .Select(c => (Name: ReadCellString(c), ColNum: c.Address.ColumnNumber))
                .Where(h => !string.IsNullOrWhiteSpace(h.Name))
                .ToList();
            if (!headerCols.Any()) return;

            var colDefs = headerCols.Select(h => $"\"{h.Name}\" TEXT");
            ExecNonQuery(conn, $"DROP TABLE IF EXISTS \"{tableName}\"");
            ExecNonQuery(conn, $"CREATE TABLE \"{tableName}\"({string.Join(",", colDefs)})");

            var columns = string.Join(",", headerCols.Select(h => $"\"{h.Name}\""));
            var values = string.Join(",", headerCols.Select((h, i) => $"$p{i}"));
            using var ins = conn.CreateCommand();
            ins.CommandText = $"INSERT INTO \"{tableName}\"({columns}) VALUES({values})";
            for (int i = 0; i < headerCols.Count; i++) ins.Parameters.Add(new SqliteParameter($"$p{i}", null));

            foreach (var row in used.RowsUsed().Skip(1))
            {
                // Skip completely empty rows
                bool anyValue = false;
                for (int i = 0; i < headerCols.Count; i++)
                {
                    var cell = row.WorksheetRow().Cell(headerCols[i].ColNum);
                    string val = ReadCellString(cell);
                    if (!string.IsNullOrEmpty(val)) anyValue = true;
                    ins.Parameters[$"$p{i}"].Value = val ?? string.Empty;
                }
                if (anyValue)
                {
                    ins.ExecuteNonQuery();
                }
            }

            if (headerCols.Any(h => string.Equals(h.Name, "Item", StringComparison.OrdinalIgnoreCase)))
            {
                ExecNonQuery(conn, $"CREATE INDEX IF NOT EXISTS \"{tableName}_Item_idx\" ON \"{tableName}\"(\"Item\")");
            }
        }

        private static string ReadCellString(IXLCell cell)
        {
            if (cell == null) return string.Empty;
            if (cell.IsMerged())
            {
                cell = cell.MergedRange().FirstCell();
            }

            if (cell.HasFormula)
            {
                try
                {
                    var cached = cell.CachedValue;
                    if (!cached.IsBlank && !cached.IsError)
                    {
                        return FormatXLCellValue(cached);
                    }
                }
                catch
                {
                    // Fall back to runtime evaluation below
                }

                try
                {
                    return FormatXLCellValue(cell.Value);
                }
                catch
                {
                    return cell.GetString().Trim();
                }
            }

            if (cell.DataType == XLDataType.Number)
            {
                return cell.GetDouble().ToString("0.####", CultureInfo.InvariantCulture);
            }

            return cell.GetString().Trim();
        }

        private static string FormatXLCellValue(XLCellValue value)
        {
            if (value.IsBlank || value.IsError) return string.Empty;
            if (value.IsNumber)
            {
                return value.GetNumber().ToString("0.####", CultureInfo.InvariantCulture);
            }
            if (value.IsBoolean)
            {
                return value.GetBoolean() ? "true" : "false";
            }
            return value.ToString().Trim();
        }

        private static void ExecNonQuery(SqliteConnection conn, string sql)
        {
            using var cmd = conn.CreateCommand();
            cmd.CommandText = sql;
            cmd.ExecuteNonQuery();
        }
    }
}
