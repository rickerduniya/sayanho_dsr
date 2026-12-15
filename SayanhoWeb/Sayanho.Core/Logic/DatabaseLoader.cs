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
        private static readonly object _cacheLock = new();
        private static Dictionary<string, string>? _indexSheetMap;
        private static List<ScheduleIndexEntry>? _indexCatalogCache;
        private static List<Dictionary<string, string>>? _cpwdSettingsCache;
        private static readonly Dictionary<string, (List<string> Columns, List<Dictionary<string, string>> Rows)> _tableCache =
            new(StringComparer.OrdinalIgnoreCase);

        // Legacy UI / schematic aliases -> authoritative schedule items
        private static readonly Dictionary<string, string> LegacyItemAliases = new(StringComparer.OrdinalIgnoreCase)
        {
            ["Bulb"] = "LED Light",
            ["Tube Light"] = "LED Light",
            ["AC Point"] = "Air Conditioning",
            ["Split AC"] = "Air Conditioning",
            ["Geyser"] = "Power & Industrial Socket",
            ["Geyser Point"] = "Power & Industrial Socket",
            ["Bell"] = "Call Bell",
            ["Avg. 5A Switch Board"] = "Point Switch Board",
            ["Compression Glands"] = "Cable End Termination",
            ["Finishing Cable Ends"] = "Cable End Termination",
            ["Fans (AC, Exhaust, Circulator)"] = "Ceiling Fan",
            ["Blanking Plate"] = "Blanking Plate"
        };

        public static void ClearCache()
        {
            lock (_cacheLock)
            {
                _indexSheetMap = null;
                _indexCatalogCache = null;
                _cpwdSettingsCache = null;
                _tableCache.Clear();
            }
        }

        public static void Initialize(string contentRootPath)
        {
            if (initialized && File.Exists(dbPath)) return;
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
                    if (!File.Exists(dbPath) || !HasCpwdSchema(dbPath))
                    {
                        initialized = false;
                        throw;
                    }
                }
            }

            if (File.Exists(dbPath))
            {
                ClearCache();
                WarmCaches();
                initialized = true;
                VoltageDropCalculator.ReloadTables();
            }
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
            var mode = File.Exists(dbPath) ? SqliteOpenMode.ReadOnly : SqliteOpenMode.ReadWriteCreate;
            var cs = new SqliteConnectionStringBuilder
            {
                DataSource = dbPath,
                Mode = mode
            };
            var conn = new SqliteConnection(cs.ToString());
            conn.Open();
            return conn;
        }

        private static void WarmCaches()
        {
            lock (_cacheLock)
            {
                if (_indexSheetMap != null && _indexCatalogCache != null) return;
                if (!File.Exists(dbPath)) return;

                using var conn = OpenConnection();
                LoadIndexIntoCacheUnlocked(conn);
            }
        }

        private static void LoadIndexIntoCacheUnlocked(SqliteConnection conn)
        {
            var sheetMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            var catalog = new List<ScheduleIndexEntry>();

            using (var cmd = conn.CreateCommand())
            {
                cmd.CommandText = "SELECT * FROM \"Index\"";
                using var reader = cmd.ExecuteReader();
                var cols = Enumerable.Range(0, reader.FieldCount).Select(i => reader.GetName(i)).ToList();
                while (reader.Read())
                {
                    string item = cols.Contains("Item") ? reader["Item"]?.ToString() ?? string.Empty : string.Empty;
                    string sheet = cols.Contains("Sheet") ? reader["Sheet"]?.ToString() ?? string.Empty : string.Empty;
                    if (!string.IsNullOrWhiteSpace(item) && !string.IsNullOrWhiteSpace(sheet))
                    {
                        sheetMap[item] = sheet;
                    }
                    catalog.Add(new ScheduleIndexEntry
                    {
                        Item = item,
                        Sheet = sheet,
                        Chapter = cols.Contains("Chapter") ? reader["Chapter"]?.ToString() ?? string.Empty : string.Empty,
                        PriorityTaxBasis = cols.Contains("PriorityTaxBasis") ? reader["PriorityTaxBasis"]?.ToString() ?? string.Empty : string.Empty,
                        Source = cols.Contains("Source") ? reader["Source"]?.ToString() ?? string.Empty : string.Empty
                    });
                }
            }

            _indexSheetMap = sheetMap;
            _indexCatalogCache = catalog;
        }

        private static (List<string> Columns, List<Dictionary<string, string>> Rows) GetCachedTable(string sheet)
        {
            lock (_cacheLock)
            {
                if (_tableCache.TryGetValue(sheet, out var cached))
                {
                    return cached;
                }

                var cols = new List<string>();
                var rows = new List<Dictionary<string, string>>();
                if (File.Exists(dbPath) && IsSafeTableName(sheet))
                {
                    using var conn = OpenConnection();
                    using var cmd = conn.CreateCommand();
                    cmd.CommandText = $"SELECT * FROM \"{sheet}\"";
                    using var reader = cmd.ExecuteReader();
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

                var entry = (cols, rows);
                _tableCache[sheet] = entry;
                return entry;
            }
        }

        private static bool IsSafeTableName(string name) =>
            !string.IsNullOrWhiteSpace(name) && !name.Contains('"') && !name.Contains(';');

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

            WarmCaches();

            string lookupName = itemName.Trim();
            string sheet = string.Empty;
            lock (_cacheLock)
            {
                if (_indexSheetMap != null)
                {
                    _indexSheetMap.TryGetValue(lookupName, out sheet!);
                }
            }

            // Fallback aliases for legacy SLD items or shared tables
            if (string.IsNullOrWhiteSpace(sheet) && LegacyItemAliases.TryGetValue(lookupName, out var mappedItem))
            {
                lookupName = mappedItem;
                lock (_cacheLock)
                {
                    if (_indexSheetMap != null)
                    {
                        _indexSheetMap.TryGetValue(lookupName, out sheet!);
                    }
                }
            }

            if (string.IsNullOrWhiteSpace(sheet) && string.Equals(lookupName, "Blanking Plate", StringComparison.OrdinalIgnoreCase))
            {
                sheet = "4";
            }

            if (string.IsNullOrWhiteSpace(sheet)) return (list, alt1, alt2);

            var table = GetCachedTable(sheet);
            var rows = table.Rows
                .Where(r => string.Equals(r.GetValueOrDefault("Item", string.Empty), lookupName, StringComparison.OrdinalIgnoreCase))
                .ToList();
            if (rows.Count == 0 && table.Rows.Count > 0 && table.Columns.All(c => !string.Equals(c, "Item", StringComparison.OrdinalIgnoreCase)))
            {
                rows = table.Rows;
            }
            if (rows.Count == 0) return (list, alt1, alt2);

            var keys = table.Columns;

            // Build output dictionaries taking only selectable property columns between Item and first rate/tax column
            foreach (var row in rows)
            {
                var outRow = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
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

                string canonicalRate = !string.IsNullOrEmpty(rateInfo.CanonicalRateCol)
                    ? row.GetValueOrDefault(rateInfo.CanonicalRateCol, string.Empty)
                    : string.Empty;

                string exclRate = !string.IsNullOrEmpty(rateInfo.ExclCol)
                    ? row.GetValueOrDefault(rateInfo.ExclCol, string.Empty)
                    : string.Empty;
                string inclRate = !string.IsNullOrEmpty(rateInfo.InclCol)
                    ? row.GetValueOrDefault(rateInfo.InclCol, string.Empty)
                    : canonicalRate;

                // Ensure clean GST+LWC tax parity for P1 tax-inclusive rows across both mixed sheets (34/36/37/39)
                // and P1-only sheets (no ExclCol): back-calculate base excl. 18% GST + 1% LWC (factor 1.1918)
                bool isTaxInclP1Row =
                    (row.TryGetValue("Tax Basis", out var taxBasis) && taxBasis.Contains("Incl.", StringComparison.OrdinalIgnoreCase)) ||
                    string.IsNullOrEmpty(rateInfo.ExclCol);

                if (isTaxInclP1Row &&
                    double.TryParse(inclRate, System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out double inclParsed) &&
                    inclParsed > 0)
                {
                    exclRate = Math.Round(inclParsed / 1.1918, 2).ToString("0.##", System.Globalization.CultureInfo.InvariantCulture);
                    if (string.Equals(effectiveTaxMode, "Dept_TaxExclusive", StringComparison.OrdinalIgnoreCase))
                    {
                        canonicalRate = exclRate;
                    }
                }

                outRow["Rate"] = canonicalRate;
                outRow["Rate_Excl_Tax"] = exclRate;
                outRow["Rate_Incl_Tax"] = inclRate;

                if (row.ContainsKey("Unit")) outRow["Unit"] = row["Unit"];
                if (row.ContainsKey("Description")) outRow["Description"] = row["Description"];
                if (row.ContainsKey("GS")) outRow["GS"] = row["GS"];
                if (row.ContainsKey("Source")) outRow["Source"] = row["Source"];
                if (row.ContainsKey("Tax Basis")) outRow["Tax Basis"] = row["Tax Basis"];

                if (string.Equals(itemName, "Geyser Point", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(itemName, "Geyser", StringComparison.OrdinalIgnoreCase))
                {
                    outRow["Power"] = "2000 W";
                }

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
                foreach (var row in rows)
                {
                    string company = row.GetValueOrDefault("Company", string.Empty);
                    bool match = compareSpecs.All(kv =>
                        row.TryGetValue(kv.Key, out var val) &&
                        string.Equals(val ?? string.Empty, kv.Value, StringComparison.Ordinal));
                    if (match && !string.IsNullOrEmpty(company))
                    {
                        alternatives.Add(company);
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
            if (!initialized) return new List<ScheduleIndexEntry>();
            WarmCaches();
            lock (_cacheLock)
            {
                return _indexCatalogCache != null
                    ? _indexCatalogCache.Select(e => new ScheduleIndexEntry
                    {
                        Item = e.Item,
                        Sheet = e.Sheet,
                        Chapter = e.Chapter,
                        PriorityTaxBasis = e.PriorityTaxBasis,
                        Source = e.Source
                    }).ToList()
                    : new List<ScheduleIndexEntry>();
            }
        }

        public static List<Dictionary<string, string>> LoadCpwdSettingsDar()
        {
            if (!initialized) return new List<Dictionary<string, string>>();
            lock (_cacheLock)
            {
                if (_cpwdSettingsCache == null)
                {
                    var table = GetCachedTable("CPWD_Settings_DAR");
                    _cpwdSettingsCache = table.Rows.Select(r => new Dictionary<string, string>(r, StringComparer.OrdinalIgnoreCase)).ToList();
                }
                return _cpwdSettingsCache.Select(r => new Dictionary<string, string>(r, StringComparer.OrdinalIgnoreCase)).ToList();
            }
        }

        /// <summary>
        /// Loads cable capacity tables for any installation method ("In Air", "Ground", or "Duct").
        /// Defaults to "In Air" if method is omitted.
        /// </summary>
        public static Dictionary<string, Dictionary<string, SortedDictionary<double, int>>> LoadCableCapacityTables(string? installationMethod = null)
        {
            var result = new Dictionary<string, Dictionary<string, SortedDictionary<double, int>>>(StringComparer.OrdinalIgnoreCase);
            if (!initialized) return result;

            string methodFilter = string.IsNullOrWhiteSpace(installationMethod)
                ? "In Air"
                : (installationMethod.Contains("Ground", StringComparison.OrdinalIgnoreCase)
                    ? "Ground"
                    : (installationMethod.Contains("Duct", StringComparison.OrdinalIgnoreCase) ? "Duct" : "In Air"));

            LoadCableCapacityForMaterial("22", "Aluminium", methodFilter, result);
            LoadCableCapacityForMaterial("23", "Copper", methodFilter, result);

            return result;
        }

        private static void LoadCableCapacityForMaterial(
            string tableName,
            string conductorName,
            string methodFilter,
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
                var table = GetCachedTable(tableName);
                string? sizeCol = null;
                string? singleCoreCol = null;
                string? twinCoreCol = null;
                string? threeFourCoreCol = null;

                foreach (var colName in table.Columns)
                {
                    if (colName.Contains("Size", StringComparison.OrdinalIgnoreCase))
                        sizeCol = colName;
                    else if (colName.Contains(methodFilter, StringComparison.OrdinalIgnoreCase) &&
                             (colName.Contains("Single Core", StringComparison.OrdinalIgnoreCase) || colName.Contains("1C", StringComparison.OrdinalIgnoreCase)))
                        singleCoreCol = colName;
                    else if (colName.Contains(methodFilter, StringComparison.OrdinalIgnoreCase) &&
                             (colName.Contains("Twin Core", StringComparison.OrdinalIgnoreCase) || colName.Contains("2C", StringComparison.OrdinalIgnoreCase)))
                        twinCoreCol = colName;
                    else if (colName.Contains(methodFilter, StringComparison.OrdinalIgnoreCase) &&
                             (colName.Contains("3/3.5/4 Core", StringComparison.OrdinalIgnoreCase) ||
                              colName.Contains("3/3.5/4C", StringComparison.OrdinalIgnoreCase) ||
                              colName.Contains("3 Core", StringComparison.OrdinalIgnoreCase)))
                        threeFourCoreCol = colName;
                }

                if (sizeCol == null)
                {
                    Console.WriteLine($"Warning: Could not find Size column in {tableName}");
                    return;
                }

                foreach (var row in table.Rows)
                {
                    string sizeStr = row.GetValueOrDefault(sizeCol, string.Empty);
                    if (string.IsNullOrWhiteSpace(sizeStr)) continue;
                    if (!double.TryParse(sizeStr, System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out double size)) continue;

                    if (singleCoreCol != null && int.TryParse(row.GetValueOrDefault(singleCoreCol, string.Empty), out int c1))
                        materialDict["Single Core"][size] = c1;
                    if (twinCoreCol != null && int.TryParse(row.GetValueOrDefault(twinCoreCol, string.Empty), out int c2))
                        materialDict["Twin Core"][size] = c2;
                    if (threeFourCoreCol != null && int.TryParse(row.GetValueOrDefault(threeFourCoreCol, string.Empty), out int c34))
                        materialDict["3-4 Core"][size] = c34;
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

            try
            {
                var table = GetCachedTable("24");
                string? sizeCol = table.Columns.FirstOrDefault(c => c.Contains("Size", StringComparison.OrdinalIgnoreCase));
                string? currentCol = table.Columns.FirstOrDefault(c =>
                    c.Contains("Current", StringComparison.OrdinalIgnoreCase) && c.Contains("Capacity", StringComparison.OrdinalIgnoreCase));

                if (sizeCol == null || currentCol == null)
                {
                    Console.WriteLine("Warning: Could not find Size or Current Capacity columns in wire table");
                    return result;
                }

                foreach (var row in table.Rows)
                {
                    string sizeStr = row.GetValueOrDefault(sizeCol, string.Empty);
                    string currentStr = row.GetValueOrDefault(currentCol, string.Empty);
                    if (double.TryParse(sizeStr, System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out double size) &&
                        int.TryParse(currentStr, out int current))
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
