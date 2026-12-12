using System;
using System.Collections.Generic;
using System.Data;
using System.IO;
using System.Linq;
using Microsoft.Data.Sqlite;

namespace Sayanho.Core.Logic
{
    public class ScheduleIndexEntry
    {
        public string Item { get; set; } = string.Empty;
        public string Sheet { get; set; } = string.Empty;
        public string Chapter { get; set; } = string.Empty;
        public string PriorityTaxBasis { get; set; } = string.Empty;
        public string Source { get; set; } = string.Empty;
    }

    public static class DatabaseLoader
    {
        private static string dbPath = string.Empty;
        private static bool initialized = false;

        public static void Initialize(string contentRootPath)
        {
            if (initialized) return;
            // Ensure SQLite native bits are initialized
            SQLitePCL.Batteries_V2.Init();

            string appData = Path.Combine(contentRootPath, "Data");
            Directory.CreateDirectory(appData);
            dbPath = Path.Combine(appData, "schedule.db");

            bool dbCreated = false;
            string excel = Path.Combine(contentRootPath, "Schedule.xlsx");
            bool needsMigration = !File.Exists(dbPath);

            if (!needsMigration && File.Exists(excel))
            {
                // Re-migrate if Schedule.xlsx was updated or if DB is missing CPWD_Settings_DAR
                try
                {
                    if (File.GetLastWriteTimeUtc(excel) > File.GetLastWriteTimeUtc(dbPath) || !HasCpwdSchema(dbPath))
                    {
                        needsMigration = true;
                    }
                }
                catch
                {
                    needsMigration = true;
                }
            }

            if (needsMigration)
            {
                try
                {
                    if (!File.Exists(excel))
                    {
                        string enc = Path.Combine(contentRootPath, "Schedule_encrypted.xlsx");
                        if (File.Exists(enc))
                        {
                            // Decrypt to temp via existing ExcelLoader tool
                            string dec = ExcelLoader.DecryptExcelFile(enc);
                            if (!string.IsNullOrEmpty(dec))
                            {
                                ScheduleMigrator.ConvertExcelToDatabase(dec, dbPath, null);
                                try { File.Delete(dec); } catch { }
                                dbCreated = true;
                            }
                        }
                        else
                        {
                            Console.WriteLine("No Schedule.xlsx or Schedule_encrypted.xlsx found.");
                        }
                    }
                    else
                    {
                        ScheduleMigrator.ConvertExcelToDatabase(excel, dbPath, null);
                        dbCreated = true;
                    }

                    if (dbCreated)
                    {
                        Console.WriteLine($"Database automatically created/migrated at: {dbPath}");
                    }
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"Error during database auto-creation: {ex.Message}");
                }
            }

            initialized = true;
        }

        private static bool HasCpwdSchema(string sqlitePath)
        {
            try
            {
                var cs = new SqliteConnectionStringBuilder { DataSource = sqlitePath, Mode = SqliteOpenMode.ReadOnly };
                using var conn = new SqliteConnection(cs.ToString());
                conn.Open();
                using var cmd = conn.CreateCommand();
                cmd.CommandText = "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='CPWD_Settings_DAR'";
                var count = Convert.ToInt32(cmd.ExecuteScalar());
                return count > 0;
            }
            catch
            {
                return false;
            }
        }

        public static SqliteConnection OpenConnection()
        {
            var cs = new SqliteConnectionStringBuilder
            {
                DataSource = dbPath,
                Mode = SqliteOpenMode.ReadWriteCreate
            };
            var conn = new SqliteConnection(cs.ToString());
            conn.Open();
            // No encryption - plain SQLite
            return conn;
        }

        public static (List<Dictionary<string, string>> Properties, string AlternativeCompany1, string AlternativeCompany2) LoadDefaultPropertiesFromDatabase(string itemName, int condition, string? taxParityMode = null)
        {
            var list = new List<Dictionary<string, string>>();
            string alt1 = string.Empty;
            string alt2 = string.Empty;
            if (string.IsNullOrWhiteSpace(itemName)) return (list, alt1, alt2);

            if (!initialized)
            {
                return (list, alt1, alt2);
            }

            string effectiveTaxMode = string.IsNullOrWhiteSpace(taxParityMode)
                ? ApplicationSettings.Instance.TaxParityMode
                : taxParityMode;

            using var conn = OpenConnection();
            // 1) resolve sheet from Index
            string sheet = string.Empty;
            using (var cmd = conn.CreateCommand())
            {
                cmd.CommandText = "SELECT \"Sheet\" FROM \"Index\" WHERE \"Item\" = $item COLLATE NOCASE";
                cmd.Parameters.AddWithValue("$item", itemName);
                var result = cmd.ExecuteScalar();
                if (result != null)
                {
                    sheet = Convert.ToString(result) ?? string.Empty;
                }
            }

            // Fallback for sub-items stored inside another sheet (e.g. Blanking Plate in Sheet 4)
            if (string.IsNullOrWhiteSpace(sheet) && string.Equals(itemName, "Blanking Plate", StringComparison.OrdinalIgnoreCase))
            {
                sheet = "4";
            }
            if (string.IsNullOrWhiteSpace(sheet) && string.Equals(itemName, "Fans (AC, Exhaust, Circulator)", StringComparison.OrdinalIgnoreCase))
            {
                sheet = "35";
                itemName = "Ceiling Fan";
            }

            if (string.IsNullOrWhiteSpace(sheet)) return (list, alt1, alt2);

            // 2) fetch rows for itemName
            var rows = new List<Dictionary<string, string>>();
            using (var cmd = conn.CreateCommand())
            {
                cmd.CommandText = $"SELECT * FROM \"{sheet}\" WHERE \"Item\" = $item COLLATE NOCASE";
                cmd.Parameters.AddWithValue("$item", itemName);
                using var reader = cmd.ExecuteReader();
                var cols = new List<string>();
                for (int i = 0; i < reader.FieldCount; i++) cols.Add(reader.GetName(i));
                while (reader.Read())
                {
                    var dict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                    foreach (var col in cols)
                    {
                        dict[col] = reader[col]?.ToString() ?? string.Empty;
                    }
                    rows.Add(dict);
                }
            }
            if (rows.Count == 0) return (list, alt1, alt2);

            // Build output dictionaries taking only selectable property columns between Item and first rate/tax column
            foreach (var row in rows)
            {
                var outRow = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                var keys = new List<string>(row.Keys);
                var rateInfo = ResolveRateColumnInfo(keys, effectiveTaxMode);

                int iItem = keys.FindIndex(k => string.Equals(k, "Item", StringComparison.OrdinalIgnoreCase));
                if (iItem >= 0 && rateInfo.FirstMetaOrRateIdx > iItem)
                {
                    for (int i = iItem + 1; i < rateInfo.FirstMetaOrRateIdx; i++)
                    {
                        var k = keys[i];
                        outRow[k] = row.GetValueOrDefault(k, string.Empty);
                    }
                }

                // Always inject canonical Rate plus tax-transparent & metadata columns
                string canonicalRate = !string.IsNullOrEmpty(rateInfo.CanonicalRateCol)
                    ? row.GetValueOrDefault(rateInfo.CanonicalRateCol, string.Empty)
                    : string.Empty;
                outRow["Rate"] = canonicalRate;

                string exclRate = !string.IsNullOrEmpty(rateInfo.ExclCol)
                    ? row.GetValueOrDefault(rateInfo.ExclCol, string.Empty)
                    : string.Empty;
                string inclRate = !string.IsNullOrEmpty(rateInfo.InclCol)
                    ? row.GetValueOrDefault(rateInfo.InclCol, string.Empty)
                    : canonicalRate;

                // For mixed Sheet 36 P1 rows, Rate (Schedule) already includes GST+LWC
                if (row.TryGetValue("Tax Basis", out var taxBasis) &&
                    taxBasis.Contains("Incl.", StringComparison.OrdinalIgnoreCase))
                {
                    exclRate = string.Empty;
                }

                outRow["Rate_Excl_Tax"] = exclRate;
                outRow["Rate_Incl_Tax"] = inclRate;

                if (row.ContainsKey("Unit")) outRow["Unit"] = row["Unit"];
                if (row.ContainsKey("Description")) outRow["Description"] = row["Description"];
                if (row.ContainsKey("GS")) outRow["GS"] = row["GS"];
                if (row.ContainsKey("Source")) outRow["Source"] = row["Source"];
                if (row.ContainsKey("Tax Basis")) outRow["Tax Basis"] = row["Tax Basis"];

                list.Add(outRow);
                if (condition == 1) break;
            }

            // Alternative companies when condition == 1
            if (condition == 1 && list.Count > 0)
            {
                var baseSpecs = new Dictionary<string, string>(list[0], StringComparer.OrdinalIgnoreCase);
                foreach (var metaKey in new[] { "Rate", "Rate_Excl_Tax", "Rate_Incl_Tax", "Unit", "Description", "GS", "Source", "Tax Basis" })
                {
                    baseSpecs.Remove(metaKey);
                }
                // Specs except Company
                var compareSpecs = new Dictionary<string, string>(baseSpecs, StringComparer.OrdinalIgnoreCase);
                var companyKey = compareSpecs.Keys.FirstOrDefault(k => string.Equals(k, "Company", StringComparison.OrdinalIgnoreCase));
                if (companyKey != null) compareSpecs.Remove(companyKey);

                var alternatives = new List<string>();
                using (var cmd = conn.CreateCommand())
                {
                    cmd.CommandText = $"SELECT * FROM \"{sheet}\" WHERE \"Item\" = $item COLLATE NOCASE";
                    cmd.Parameters.AddWithValue("$item", itemName);
                    using var rdr = cmd.ExecuteReader();
                    var cols = new List<string>();
                    for (int i = 0; i < rdr.FieldCount; i++) cols.Add(rdr.GetName(i));
                    while (rdr.Read())
                    {
                        string company = string.Empty;
                        if (cols.Contains("Company", StringComparer.OrdinalIgnoreCase))
                        {
                            company = rdr["Company"]?.ToString() ?? string.Empty;
                        }

                        bool match = true;
                        foreach (var kv in compareSpecs)
                        {
                            if (cols.Contains(kv.Key, StringComparer.OrdinalIgnoreCase))
                            {
                                var val = rdr[kv.Key]?.ToString() ?? string.Empty;
                                if (!string.Equals(val, kv.Value, StringComparison.Ordinal)) { match = false; break; }
                            }
                            else
                            {
                                match = false;
                                break;
                            }
                        }
                        if (match && !string.IsNullOrEmpty(company))
                        {
                            alternatives.Add(company);
                        }
                    }
                }
                var distinct = new List<string>();
                foreach (var c in alternatives)
                    if (!distinct.Contains(c, StringComparer.OrdinalIgnoreCase)) distinct.Add(c);
                if (distinct.Count >= 1) alt1 = distinct[0];
                if (distinct.Count >= 2) alt2 = distinct[1];
            }

            return (list, alt1, alt2);
        }

        private static (string CanonicalRateCol, string? ExclCol, string? InclCol, int FirstMetaOrRateIdx) ResolveRateColumnInfo(List<string> keys, string taxParityMode)
        {
            bool useExclusive = string.Equals(taxParityMode, "Dept_TaxExclusive", StringComparison.OrdinalIgnoreCase);

            int idxTaxBasis = keys.FindIndex(k => string.Equals(k, "Tax Basis", StringComparison.OrdinalIgnoreCase));
            int idxExcl = keys.FindIndex(k => string.Equals(k, "Rate (Excl. GST+LWC)", StringComparison.OrdinalIgnoreCase));
            int idxIncl = keys.FindIndex(k => string.Equals(k, "Rate (Incl. 18% GST+1% LWC)", StringComparison.OrdinalIgnoreCase));
            int idxSched = keys.FindIndex(k => string.Equals(k, "Rate (Schedule)", StringComparison.OrdinalIgnoreCase));
            int idxCpwdIncl = keys.FindIndex(k => string.Equals(k, "Rate (CPWD Incl. GST+LWC)", StringComparison.OrdinalIgnoreCase));
            int idxPlainRate = keys.FindIndex(k => string.Equals(k, "Rate", StringComparison.OrdinalIgnoreCase));

            // Mixed Sheet 36
            if (idxSched >= 0 && idxCpwdIncl >= 0)
            {
                int firstIdx = idxTaxBasis >= 0 ? Math.Min(idxTaxBasis, idxSched) : idxSched;
                return (useExclusive ? keys[idxSched] : keys[idxCpwdIncl], keys[idxSched], keys[idxCpwdIncl], firstIdx);
            }

            // Priority 2 dual-tax sheets (9, 34, 35, 37, 38, 39)
            if (idxExcl >= 0 && idxIncl >= 0)
            {
                return (useExclusive ? keys[idxExcl] : keys[idxIncl], keys[idxExcl], keys[idxIncl], idxExcl);
            }

            // Priority 1 single-rate sheets
            if (idxPlainRate >= 0)
            {
                return (keys[idxPlainRate], null, keys[idxPlainRate], idxPlainRate);
            }

            return (string.Empty, null, null, keys.Count);
        }

        public static List<ScheduleIndexEntry> LoadIndexCatalog()
        {
            var result = new List<ScheduleIndexEntry>();
            if (!initialized) return result;

            using var conn = OpenConnection();
            using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT * FROM \"Index\"";
            using var reader = cmd.ExecuteReader();
            var cols = Enumerable.Range(0, reader.FieldCount).Select(i => reader.GetName(i)).ToList();

            while (reader.Read())
            {
                result.Add(new ScheduleIndexEntry
                {
                    Item = cols.Contains("Item") ? reader["Item"]?.ToString() ?? string.Empty : string.Empty,
                    Sheet = cols.Contains("Sheet") ? reader["Sheet"]?.ToString() ?? string.Empty : string.Empty,
                    Chapter = cols.Contains("Chapter") ? reader["Chapter"]?.ToString() ?? string.Empty : string.Empty,
                    PriorityTaxBasis = cols.Contains("PriorityTaxBasis") ? reader["PriorityTaxBasis"]?.ToString() ?? string.Empty : string.Empty,
                    Source = cols.Contains("Source") ? reader["Source"]?.ToString() ?? string.Empty : string.Empty
                });
            }

            return result;
        }

        public static List<Dictionary<string, string>> LoadCpwdSettingsDar()
        {
            var result = new List<Dictionary<string, string>>();
            if (!initialized) return result;

            try
            {
                using var conn = OpenConnection();
                using var cmd = conn.CreateCommand();
                cmd.CommandText = "SELECT * FROM \"CPWD_Settings_DAR\"";
                using var reader = cmd.ExecuteReader();
                var cols = Enumerable.Range(0, reader.FieldCount).Select(i => reader.GetName(i)).ToList();
                while (reader.Read())
                {
                    var row = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                    foreach (var col in cols)
                    {
                        row[col] = reader[col]?.ToString() ?? string.Empty;
                    }
                    result.Add(row);
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Warning: Could not load CPWD_Settings_DAR: {ex.Message}");
            }

            return result;
        }

        public static Dictionary<string, Dictionary<string, SortedDictionary<double, int>>> LoadCableCapacityTables()
        {
            var result = new Dictionary<string, Dictionary<string, SortedDictionary<double, int>>>(StringComparer.OrdinalIgnoreCase);
            
            if (!initialized) return result;

            using var conn = OpenConnection();

            // Load Aluminium Cable Current Capacity (Table "22" from index mapping)
            LoadCableCapacityForMaterial(conn, "22", "Aluminium", result);

            // Load Copper Cable Current Capacity (Table "23" from index mapping)
            LoadCableCapacityForMaterial(conn, "23", "Copper", result);

            return result;
        }

        private static void LoadCableCapacityForMaterial(
            SqliteConnection conn, 
            string tableName, 
            string conductorName, 
            Dictionary<string, Dictionary<string, SortedDictionary<double, int>>> result)
        {
            var materialDict = new Dictionary<string, SortedDictionary<double, int>>(StringComparer.OrdinalIgnoreCase)
            {
                { "Single Core", new SortedDictionary<double, int>() },
                { "Twin Core", new SortedDictionary<double, int>() },
                { "3-4 Core", new SortedDictionary<double, int>() }
            };

            try
            {
                using var cmd = conn.CreateCommand();
                cmd.CommandText = $"SELECT * FROM \"{tableName}\"";
                using var reader = cmd.ExecuteReader();

                // Get column indices for "In Air" columns
                int sizeColIdx = -1;
                int singleCoreColIdx = -1;
                int twinCoreColIdx = -1;
                int threeFourCoreColIdx = -1;

                for (int i = 0; i < reader.FieldCount; i++)
                {
                    string colName = reader.GetName(i);
                    if (colName.Contains("Size", StringComparison.OrdinalIgnoreCase))
                        sizeColIdx = i;
                    else if (colName.Contains("In Air", StringComparison.OrdinalIgnoreCase) && 
                             (colName.Contains("Single Core", StringComparison.OrdinalIgnoreCase) ||
                              colName.Contains("1C", StringComparison.OrdinalIgnoreCase)))
                        singleCoreColIdx = i;
                    else if (colName.Contains("In Air", StringComparison.OrdinalIgnoreCase) && 
                             (colName.Contains("Twin Core", StringComparison.OrdinalIgnoreCase) ||
                              colName.Contains("2C", StringComparison.OrdinalIgnoreCase)))
                        twinCoreColIdx = i;
                    else if (colName.Contains("In Air", StringComparison.OrdinalIgnoreCase) && 
                             (colName.Contains("3/3.5/4 Core", StringComparison.OrdinalIgnoreCase) || 
                              colName.Contains("3/3.5/4C", StringComparison.OrdinalIgnoreCase) ||
                              colName.Contains("3 Core", StringComparison.OrdinalIgnoreCase)))
                        threeFourCoreColIdx = i;
                }

                if (sizeColIdx == -1)
                {
                    Console.WriteLine($"Warning: Could not find Size column in {tableName}");
                    return;
                }

                // Read all rows
                while (reader.Read())
                {
                    string sizeStr = reader[sizeColIdx]?.ToString();
                    if (string.IsNullOrWhiteSpace(sizeStr)) continue;

                    // Parse size (handle both numeric and string formats like "4")
                    if (!double.TryParse(sizeStr, out double size))
                        continue;

                    // Parse and store current ratings for each core type
                    if (singleCoreColIdx >= 0)
                    {
                        string currentStr = reader[singleCoreColIdx]?.ToString();
                        if (int.TryParse(currentStr, out int current))
                            materialDict["Single Core"][size] = current;
                    }

                    if (twinCoreColIdx >= 0)
                    {
                        string currentStr = reader[twinCoreColIdx]?.ToString();
                        if (int.TryParse(currentStr, out int current))
                            materialDict["Twin Core"][size] = current;
                    }

                    if (threeFourCoreColIdx >= 0)
                    {
                        string currentStr = reader[threeFourCoreColIdx]?.ToString();
                        if (int.TryParse(currentStr, out int current))
                            materialDict["3-4 Core"][size] = current;
                    }
                }

                result[conductorName] = materialDict;
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Error loading cable capacity for {conductorName}: {ex.Message}");
            }
        }

        public static Dictionary<double, int> LoadWireCapacityTable()
        {
            var result = new Dictionary<double, int>();
            
            if (!initialized) return result;

            using var conn = OpenConnection();

            try
            {
                using var cmd = conn.CreateCommand();
                cmd.CommandText = "SELECT * FROM \"24\""; // Sheet 24 contains Current Capacity of Copper Wire
                using var reader = cmd.ExecuteReader();

                // Get column indices
                int sizeColIdx = -1;
                int currentColIdx = -1;

                for (int i = 0; i < reader.FieldCount; i++)
                {
                    string colName = reader.GetName(i);
                    if (colName.Contains("Size", StringComparison.OrdinalIgnoreCase))
                        sizeColIdx = i;
                    else if (colName.Contains("Current", StringComparison.OrdinalIgnoreCase) && 
                             colName.Contains("Capacity", StringComparison.OrdinalIgnoreCase))
                        currentColIdx = i;
                }

                if (sizeColIdx == -1 || currentColIdx == -1)
                {
                    Console.WriteLine("Warning: Could not find Size or Current Capacity columns in wire table");
                    return result;
                }

                // Read all rows
                while (reader.Read())
                {
                    string sizeStr = reader[sizeColIdx]?.ToString();
                    string currentStr = reader[currentColIdx]?.ToString();
                    
                    if (string.IsNullOrWhiteSpace(sizeStr) || string.IsNullOrWhiteSpace(currentStr))
                        continue;

                    if (double.TryParse(sizeStr, out double size) && int.TryParse(currentStr, out int current))
                    {
                        result[size] = current;
                    }
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Error loading wire capacity table: {ex.Message}");
            }

            return result;
        }
    }
}
