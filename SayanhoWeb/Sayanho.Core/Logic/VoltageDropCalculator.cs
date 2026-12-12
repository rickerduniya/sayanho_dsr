using System;
using System.Collections.Generic;
using System.Linq;
using Microsoft.Data.Sqlite;

namespace Sayanho.Core.Logic
{
    /// <summary>
    /// Handles voltage drop calculations for cables and wires based on conductor material, size, and current.
    /// Loads voltage drop data from database:
    /// - Table "25" = Aluminium voltage drop data
    /// - Table "26" = Copper voltage drop data
    /// </summary>
    public class VoltageDropCalculator
    {
        // Cached voltage drop tables loaded from database
        private static Dictionary<double, double>? _copperWireVoltageDropTable;
        private static Dictionary<double, double>? _copperCableTwinCoreVoltageDropTable;
        private static Dictionary<double, double>? _copperCableMultiCoreVoltageDropTable;
        private static Dictionary<double, double>? _copperReactanceTable;
        private static Dictionary<double, double>? _aluminiumWireVoltageDropTable;
        private static Dictionary<double, double>? _aluminiumCableTwinCoreVoltageDropTable;
        private static Dictionary<double, double>? _aluminiumCableMultiCoreVoltageDropTable;
        private static Dictionary<double, double>? _aluminiumReactanceTable;

        private static bool _tablesLoaded = false;
        private static readonly object _loadLock = new object();

        #region Database Loading

        /// <summary>
        /// Load voltage drop tables from database if not already loaded
        /// </summary>
        private static void EnsureTablesLoaded()
        {
            if (_tablesLoaded) return;

            lock (_loadLock)
            {
                if (_tablesLoaded) return;

                try
                {
                    LoadVoltageDropTablesFromDatabase();
                    _tablesLoaded = true;
                    Console.WriteLine("Voltage drop tables loaded successfully from database.");
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"Error loading voltage drop tables from database: {ex.Message}");
                    // Initialize empty tables to prevent repeated loading attempts
                    InitializeEmptyTables();
                    _tablesLoaded = true;
                }
            }
        }

        /// <summary>
        /// Load voltage drop data from the database
        /// </summary>
        private static void LoadVoltageDropTablesFromDatabase()
        {
            using var conn = DatabaseLoader.OpenConnection();

            // Load Aluminium data from table "25"
            var aluminiumData = LoadVoltageDropTable(conn, "25");
            _aluminiumWireVoltageDropTable = aluminiumData.singleCore;
            _aluminiumCableTwinCoreVoltageDropTable = aluminiumData.twinCore;
            _aluminiumCableMultiCoreVoltageDropTable = aluminiumData.multiCore;
            _aluminiumReactanceTable = aluminiumData.reactance;

            // Load Copper data from table "26"
            var copperData = LoadVoltageDropTable(conn, "26");
            _copperWireVoltageDropTable = copperData.singleCore;
            _copperCableTwinCoreVoltageDropTable = copperData.twinCore;
            _copperCableMultiCoreVoltageDropTable = copperData.multiCore;
            _copperReactanceTable = copperData.reactance;

            Console.WriteLine($"Loaded Aluminium voltage drop data: {_aluminiumCableTwinCoreVoltageDropTable?.Count ?? 0} sizes (1-phase), {_aluminiumCableMultiCoreVoltageDropTable?.Count ?? 0} sizes (3-phase), {_aluminiumReactanceTable?.Count ?? 0} reactance entries");
            Console.WriteLine($"Loaded Copper voltage drop data: {_copperCableTwinCoreVoltageDropTable?.Count ?? 0} sizes (1-phase), {_copperCableMultiCoreVoltageDropTable?.Count ?? 0} sizes (3-phase), {_copperReactanceTable?.Count ?? 0} reactance entries");
        }

        /// <summary>
        /// Load voltage drop table from a specific database table
        /// </summary>
        private static (Dictionary<double, double> singleCore, Dictionary<double, double> twinCore, Dictionary<double, double> multiCore, Dictionary<double, double> reactance) 
            LoadVoltageDropTable(SqliteConnection conn, string tableName)
        {
            var singleCore = new Dictionary<double, double>();
            var twinCore = new Dictionary<double, double>();
            var multiCore = new Dictionary<double, double>();
            var reactance = new Dictionary<double, double>();

            try
            {
                using var cmd = conn.CreateCommand();
                cmd.CommandText = $"SELECT * FROM \"{tableName}\"";
                using var reader = cmd.ExecuteReader();

                // Find column indices for R (mV/A/m = mΩ/m) and Reactance X (mΩ/m) values
                int sizeColIdx = -1;
                int singleCoreColIdx = -1;
                int twinCoreColIdx = -1;
                int multiCoreColIdx = -1;
                int genericInAirColIdx = -1; // For simplified structure with single mV/A/m column
                int reactanceColIdx = -1;

                // Log all column names for debugging
                var allColumns = Enumerable.Range(0, reader.FieldCount).Select(i => reader.GetName(i)).ToList();
                Console.WriteLine($"Table {tableName} all columns: [{string.Join("], [", allColumns)}]");

                for (int i = 0; i < reader.FieldCount; i++)
                {
                    string colName = reader.GetName(i);
                    
                    // Try to find Size column
                    if (colName.Contains("Size", StringComparison.OrdinalIgnoreCase))
                    {
                        sizeColIdx = i;
                    }
                    else if (colName.Contains("Reactance", StringComparison.OrdinalIgnoreCase))
                    {
                        reactanceColIdx = i;
                    }
                    // Try multiple patterns for 1-phase (single core / twin core)
                    else if (colName.Contains("1 Phase", StringComparison.OrdinalIgnoreCase) ||
                             colName.Contains("1-Phase", StringComparison.OrdinalIgnoreCase) ||
                             colName.Contains("1Phase", StringComparison.OrdinalIgnoreCase) ||
                             colName.Contains("Single Phase", StringComparison.OrdinalIgnoreCase) ||
                             colName.Contains("Twin Core", StringComparison.OrdinalIgnoreCase))
                    {
                        twinCoreColIdx = i; // Use for single-phase calculations
                    }
                    // Try multiple patterns for 3-phase (3/4 core)
                    else if (colName.Contains("3 Phase", StringComparison.OrdinalIgnoreCase) ||
                             colName.Contains("3-Phase", StringComparison.OrdinalIgnoreCase) ||
                             colName.Contains("3Phase", StringComparison.OrdinalIgnoreCase) ||
                             colName.Contains("Three Phase", StringComparison.OrdinalIgnoreCase) ||
                             colName.Contains("3/3.5/4 Core", StringComparison.OrdinalIgnoreCase) ||
                             colName.Contains("3 Core", StringComparison.OrdinalIgnoreCase) ||
                             colName.Contains("Multi Core", StringComparison.OrdinalIgnoreCase))
                    {
                        multiCoreColIdx = i; // Use for 3-phase calculations
                    }
                    // Generic "In Air" column without specific phase/core type
                    // This handles simplified structure with just one mV/A/m column
                    else if (colName.Contains("In Air", StringComparison.OrdinalIgnoreCase) ||
                             colName.Contains("mV/A/m", StringComparison.OrdinalIgnoreCase))
                    {
                        // Check if it specifies a core type
                        if (colName.Contains("Single Core", StringComparison.OrdinalIgnoreCase))
                        {
                            singleCoreColIdx = i;
                        }
                        else if (colName.Contains("Twin Core", StringComparison.OrdinalIgnoreCase))
                        {
                            twinCoreColIdx = i;
                        }
                        else if (colName.Contains("3 Core", StringComparison.OrdinalIgnoreCase) ||
                                 colName.Contains("Multi", StringComparison.OrdinalIgnoreCase))
                        {
                            multiCoreColIdx = i;
                        }
                        else
                        {
                            // Generic In Air column - use for both 1-phase and 3-phase
                            genericInAirColIdx = i;
                        }
                    }
                }

                // If we found a generic "In Air" column but no specific columns,
                // use the generic column for both twin core (1-phase) and multi core (3-phase)
                if (genericInAirColIdx >= 0)
                {
                    if (twinCoreColIdx < 0)
                    {
                        twinCoreColIdx = genericInAirColIdx;
                    }
                    if (multiCoreColIdx < 0)
                    {
                        multiCoreColIdx = genericInAirColIdx;
                    }
                }

                if (sizeColIdx == -1)
                {
                    Console.WriteLine($"Warning: Could not find Size column in table {tableName}");
                    return (singleCore, twinCore, multiCore, reactance);
                }

                Console.WriteLine($"Table {tableName} detected: Size={sizeColIdx}, SingleCore={singleCoreColIdx}, TwinCore={twinCoreColIdx}, MultiCore={multiCoreColIdx}, Reactance={reactanceColIdx}, GenericInAir={genericInAirColIdx}");

                // Read all rows
                while (reader.Read())
                {
                    string? sizeStr = reader[sizeColIdx]?.ToString();
                    if (string.IsNullOrWhiteSpace(sizeStr)) continue;

                    if (!double.TryParse(sizeStr, System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out double size)) continue;

                    // Parse and store voltage drop values for each core type
                    if (singleCoreColIdx >= 0)
                    {
                        string? valueStr = reader[singleCoreColIdx]?.ToString();
                        if (double.TryParse(valueStr, System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out double value))
                        {
                            singleCore[size] = value;
                        }
                    }

                    if (twinCoreColIdx >= 0)
                    {
                        string? valueStr = reader[twinCoreColIdx]?.ToString();
                        if (double.TryParse(valueStr, System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out double value))
                        {
                            twinCore[size] = value;
                        }
                    }

                    if (multiCoreColIdx >= 0)
                    {
                        string? valueStr = reader[multiCoreColIdx]?.ToString();
                        if (double.TryParse(valueStr, System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out double value))
                        {
                            multiCore[size] = value;
                        }
                    }

                    if (reactanceColIdx >= 0)
                    {
                        string? valueStr = reader[reactanceColIdx]?.ToString();
                        if (double.TryParse(valueStr, System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out double value))
                        {
                            reactance[size] = value;
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Error loading voltage drop table {tableName}: {ex.Message}");
            }

            return (singleCore, twinCore, multiCore, reactance);
        }

        /// <summary>
        /// Initialize empty tables as fallback
        /// </summary>
        private static void InitializeEmptyTables()
        {
            _copperWireVoltageDropTable = new Dictionary<double, double>();
            _copperCableTwinCoreVoltageDropTable = new Dictionary<double, double>();
            _copperCableMultiCoreVoltageDropTable = new Dictionary<double, double>();
            _copperReactanceTable = new Dictionary<double, double>();
            _aluminiumWireVoltageDropTable = new Dictionary<double, double>();
            _aluminiumCableTwinCoreVoltageDropTable = new Dictionary<double, double>();
            _aluminiumCableMultiCoreVoltageDropTable = new Dictionary<double, double>();
            _aluminiumReactanceTable = new Dictionary<double, double>();
        }

        /// <summary>
        /// Force reload of voltage drop tables from database
        /// </summary>
        public static void ReloadTables()
        {
            lock (_loadLock)
            {
                _tablesLoaded = false;
                try
                {
                    LoadVoltageDropTablesFromDatabase();
                    _tablesLoaded = true;
                }
                catch
                {
                    InitializeEmptyTables();
                    _tablesLoaded = true;
                }
            }
        }

        #endregion

        #region Properties to Access Tables

        private static Dictionary<double, double> CopperWireVoltageDropTable
        {
            get
            {
                EnsureTablesLoaded();
                return _copperWireVoltageDropTable ?? new Dictionary<double, double>();
            }
        }

        private static Dictionary<double, double> CopperCableTwinCoreVoltageDropTable
        {
            get
            {
                EnsureTablesLoaded();
                return _copperCableTwinCoreVoltageDropTable ?? new Dictionary<double, double>();
            }
        }

        private static Dictionary<double, double> CopperCableMultiCoreVoltageDropTable
        {
            get
            {
                EnsureTablesLoaded();
                return _copperCableMultiCoreVoltageDropTable ?? new Dictionary<double, double>();
            }
        }

        private static Dictionary<double, double> AluminiumWireVoltageDropTable
        {
            get
            {
                EnsureTablesLoaded();
                return _aluminiumWireVoltageDropTable ?? new Dictionary<double, double>();
            }
        }

        private static Dictionary<double, double> AluminiumCableTwinCoreVoltageDropTable
        {
            get
            {
                EnsureTablesLoaded();
                return _aluminiumCableTwinCoreVoltageDropTable ?? new Dictionary<double, double>();
            }
        }

        private static Dictionary<double, double> AluminiumCableMultiCoreVoltageDropTable
        {
            get
            {
                EnsureTablesLoaded();
                return _aluminiumCableMultiCoreVoltageDropTable ?? new Dictionary<double, double>();
            }
        }

        #endregion

        /// <summary>
        /// Calculate voltage drop for a cable connection based on phase type.
        /// Uses Twin Core values for single-phase and 3/4 Core values for 3-phase.
        /// Always uses "In Air" installation method values.
        /// </summary>
        /// <param name="conductor">Conductor material (Copper/Aluminium)</param>
        /// <param name="cableSize">Cable size in sq.mm</param>
        /// <param name="current">Current in amperes</param>
        /// <param name="length">Cable length in metres</param>
        /// <param name="isThreePhase">True for 3-phase system, false for single-phase</param>
        /// <returns>Voltage drop in volts</returns>
        public static double CalculateCableVoltageDrop(string conductor, double cableSize, double current, double length, bool isThreePhase = false, double powerFactor = 0.85)
        {
            var (voltageDropVolts, _, _) = CalculateCableVoltageDropWithDetails(conductor, cableSize, current, length, isThreePhase, powerFactor);
            return voltageDropVolts;
        }

        /// <summary>
        /// Calculate voltage drop for a cable and return detailed results including effective Z = R cos(phi) + X sin(phi) (mV/A/m).
        /// </summary>
        public static (double voltageDropVolts, double mVPerAmpPerMeter, double phaseMultiplier) CalculateCableVoltageDropWithDetails(
            string conductor, double cableSize, double current, double length, bool isThreePhase = false, double powerFactor = 0.85)
        {
            if (!ApplicationSettings.Instance.VoltageDropEnabled)
            {
                return (0, 0, 0);
            }

            var voltageDropTable = GetVoltageDropTableByPhase(conductor, isThreePhase);
            string phaseType = isThreePhase ? "3-phase (3/4 Core)" : "Single-phase (Twin Core)";
            
            if (voltageDropTable == null || !voltageDropTable.Any())
            {
                Console.WriteLine($"Warning: No voltage drop table found for {conductor} {phaseType}");
                return (0, 0, 0);
            }

            double rPerMeter = GetVoltageDropForSize(voltageDropTable, cableSize);
            if (rPerMeter <= 0)
            {
                Console.WriteLine($"Warning: No voltage drop data found for cable size {cableSize} sq.mm");
                return (0, 0, 0);
            }

            double xPerMeter = GetReactanceForSize(conductor, cableSize);
            double effectiveImpedance = ComputeEffectiveImpedance(rPerMeter, xPerMeter, powerFactor);

            // Standard IEC/IS 732 voltage drop formula:
            // Single-phase: VD = 2 * (R*cosPhi + X*sinPhi) * I * L / 1000
            // Three-phase:  VD = sqrt(3) * (R*cosPhi + X*sinPhi) * I * L / 1000
            double phaseMultiplier = isThreePhase ? Math.Sqrt(3) : 2.0;
            double voltageDropVolts = (phaseMultiplier * effectiveImpedance * current * length) / 1000.0;
            
            Console.WriteLine($"Cable voltage drop: {conductor} {phaseType} {cableSize}sq.mm, {current}A, {length}m, PF={powerFactor:F2} = {voltageDropVolts:F3}V (R={rPerMeter}, X={xPerMeter}, Z_eff={effectiveImpedance:F3}, multiplier={phaseMultiplier:F3})");
            return (voltageDropVolts, effectiveImpedance, phaseMultiplier);
        }

        /// <summary>
        /// Calculate voltage drop for a cable connection (legacy method with coreCategory parameter).
        /// This method is kept for backward compatibility.
        /// </summary>
        /// <param name="conductor">Conductor material (Copper/Aluminium)</param>
        /// <param name="coreCategory">Core type category (Single Core/Twin Core/3-4 Core)</param>
        /// <param name="cableSize">Cable size in sq.mm</param>
        /// <param name="current">Current in amperes</param>
        /// <param name="length">Cable length in metres</param>
        /// <returns>Voltage drop in volts</returns>
        public static double CalculateCableVoltageDrop(string conductor, string coreCategory, double cableSize, double current, double length)
        {
            // Map coreCategory to isThreePhase
            bool isThreePhase = coreCategory != null && 
                (coreCategory.Contains("3", StringComparison.OrdinalIgnoreCase) || 
                 coreCategory.Contains("4", StringComparison.OrdinalIgnoreCase) ||
                 coreCategory.Contains("Multi", StringComparison.OrdinalIgnoreCase));
            
            return CalculateCableVoltageDrop(conductor, cableSize, current, length, isThreePhase);
        }

        /// <summary>
        /// Calculate voltage drop for a wire connection.
        /// Wires are assumed to be single-phase, so Twin Core values are used.
        /// </summary>
        /// <param name="conductor">Conductor material (Copper/Aluminium)</param>
        /// <param name="wireSize">Wire size in sq.mm</param>
        /// <param name="current">Current in amperes</param>
        /// <param name="length">Wire length in metres</param>
        /// <param name="isThreePhase">True for 3-phase system, false for single-phase (default: false for wires)</param>
        /// <returns>Voltage drop in volts</returns>
        public static double CalculateWireVoltageDrop(string conductor, double wireSize, double current, double length, bool isThreePhase = false, double powerFactor = 0.85)
        {
            if (!ApplicationSettings.Instance.VoltageDropEnabled)
            {
                return 0; // Voltage drop calculation is disabled
            }

            // Use phase-based table selection (Twin Core for single-phase, 3/4 Core for 3-phase)
            var voltageDropTable = GetVoltageDropTableByPhase(conductor, isThreePhase);
            string phaseType = isThreePhase ? "3-phase (3/4 Core)" : "Single-phase (Twin Core)";
            
            if (voltageDropTable == null || !voltageDropTable.Any())
            {
                Console.WriteLine($"Warning: No voltage drop table found for {conductor} wire {phaseType}");
                return 0;
            }

            double rPerMeter = GetVoltageDropForSize(voltageDropTable, wireSize);
            if (rPerMeter <= 0)
            {
                Console.WriteLine($"Warning: No voltage drop data found for wire size {wireSize} sq.mm");
                return 0;
            }

            double xPerMeter = GetReactanceForSize(conductor, wireSize);
            double effectiveImpedance = ComputeEffectiveImpedance(rPerMeter, xPerMeter, powerFactor);

            double phaseMultiplier = isThreePhase ? Math.Sqrt(3) : 2.0;
            double voltageDropVolts = (phaseMultiplier * effectiveImpedance * current * length) / 1000.0;
            
            Console.WriteLine($"Wire voltage drop: {conductor} {phaseType} {wireSize}sq.mm, {current}A, {length}m, PF={powerFactor:F2} = {voltageDropVolts:F3}V (R={rPerMeter}, X={xPerMeter}, Z_eff={effectiveImpedance:F3}, multiplier={phaseMultiplier:F3})");
            return voltageDropVolts;
        }

        private static double ComputeEffectiveImpedance(double rPerMeter, double xPerMeter, double powerFactor)
        {
            double clampedPf = Math.Clamp(powerFactor > 0 ? powerFactor : 0.85, 0.1, 1.0);
            double sinPhi = Math.Sqrt(Math.Max(0.0, 1.0 - clampedPf * clampedPf));
            return rPerMeter * clampedPf + xPerMeter * sinPhi;
        }

        private static double GetReactanceForSize(string conductor, double size)
        {
            EnsureTablesLoaded();
            if (string.IsNullOrWhiteSpace(conductor) || size <= 0) return 0;

            bool isCopper = conductor.Equals("Copper", StringComparison.OrdinalIgnoreCase) ||
                           conductor.Contains("Cu", StringComparison.OrdinalIgnoreCase);
            bool isAluminium = conductor.Equals("Aluminium", StringComparison.OrdinalIgnoreCase) ||
                              conductor.Contains("Al", StringComparison.OrdinalIgnoreCase);

            var reactanceTable = isCopper
                ? _copperReactanceTable
                : (isAluminium ? _aluminiumReactanceTable : null);

            if (reactanceTable == null || !reactanceTable.Any()) return 0;
            if (reactanceTable.TryGetValue(size, out double exact)) return exact;

            var smallerSizes = reactanceTable.Keys.Where(k => k < size).OrderBy(k => k).ToList();
            var largerSizes = reactanceTable.Keys.Where(k => k > size).OrderBy(k => k).ToList();

            if (smallerSizes.Any() && largerSizes.Any())
            {
                double s1 = smallerSizes.Last();
                double s2 = largerSizes.First();
                double t = (size - s1) / (s2 - s1);
                return reactanceTable[s1] + t * (reactanceTable[s2] - reactanceTable[s1]);
            }

            if (largerSizes.Any()) return reactanceTable[largerSizes.First()];
            if (smallerSizes.Any()) return reactanceTable[smallerSizes.Last()];
            return 0;
        }

        /// <summary>
        /// Get the appropriate voltage drop table based on conductor material and phase type.
        /// Single-phase uses Twin Core values, 3-phase uses 3/4 Core values.
        /// </summary>
        /// <param name="conductor">Conductor material (Copper/Aluminium)</param>
        /// <param name="isThreePhase">True for 3-phase (uses 3/4 Core), false for single-phase (uses Twin Core)</param>
        /// <returns>Voltage drop table dictionary</returns>
        private static Dictionary<double, double>? GetVoltageDropTableByPhase(string conductor, bool isThreePhase)
        {
            if (string.IsNullOrWhiteSpace(conductor))
                return null;

            conductor = conductor.Trim();

            // Normalize conductor name
            bool isCopper = conductor.Equals("Copper", StringComparison.OrdinalIgnoreCase) ||
                           conductor.Contains("Cu", StringComparison.OrdinalIgnoreCase);
            bool isAluminium = conductor.Equals("Aluminium", StringComparison.OrdinalIgnoreCase) ||
                              conductor.Contains("Al", StringComparison.OrdinalIgnoreCase);

            if (isCopper)
            {
                // Single-phase = Twin Core, 3-phase = 3/4 Core
                return isThreePhase ? CopperCableMultiCoreVoltageDropTable : CopperCableTwinCoreVoltageDropTable;
            }
            else if (isAluminium)
            {
                // Single-phase = Twin Core, 3-phase = 3/4 Core
                return isThreePhase ? AluminiumCableMultiCoreVoltageDropTable : AluminiumCableTwinCoreVoltageDropTable;
            }

            return null;
        }

        /// <summary>
        /// Get the appropriate voltage drop table for a cable based on conductor and core type (legacy method)
        /// </summary>
        private static Dictionary<double, double>? GetCableVoltageDropTable(string conductor, string coreCategory)
        {
            if (string.IsNullOrWhiteSpace(conductor) || string.IsNullOrWhiteSpace(coreCategory))
                return null;

            conductor = conductor.Trim();
            coreCategory = coreCategory.Trim();

            if (conductor.Equals("Copper", StringComparison.OrdinalIgnoreCase))
            {
                return coreCategory switch
                {
                    "Single Core" => CopperWireVoltageDropTable,
                    "Twin Core" => CopperCableTwinCoreVoltageDropTable,
                    "3-4 Core" => CopperCableMultiCoreVoltageDropTable,
                    _ => CopperCableTwinCoreVoltageDropTable
                };
            }
            else if (conductor.Equals("Aluminium", StringComparison.OrdinalIgnoreCase))
            {
                return coreCategory switch
                {
                    "Single Core" => AluminiumWireVoltageDropTable,
                    "Twin Core" => AluminiumCableTwinCoreVoltageDropTable,
                    "3-4 Core" => AluminiumCableMultiCoreVoltageDropTable,
                    _ => AluminiumCableTwinCoreVoltageDropTable
                };
            }

            return null;
        }

        /// <summary>
        /// Get the appropriate voltage drop table for a wire based on conductor material
        /// </summary>
        private static Dictionary<double, double>? GetWireVoltageDropTable(string conductor)
        {
            if (string.IsNullOrWhiteSpace(conductor))
                return null;

            conductor = conductor.Trim();

            if (conductor.Equals("Copper", StringComparison.OrdinalIgnoreCase))
            {
                return CopperWireVoltageDropTable;
            }
            else if (conductor.Equals("Aluminium", StringComparison.OrdinalIgnoreCase))
            {
                return AluminiumWireVoltageDropTable;
            }

            // Try to extract conductor from MaterialType or other properties
            if (conductor.Contains("Cu", StringComparison.OrdinalIgnoreCase) || 
                conductor.Contains("Copper", StringComparison.OrdinalIgnoreCase))
            {
                return CopperWireVoltageDropTable;
            }
            else if (conductor.Contains("Al", StringComparison.OrdinalIgnoreCase) ||
                     conductor.Contains("Aluminium", StringComparison.OrdinalIgnoreCase))
            {
                return AluminiumWireVoltageDropTable;
            }

            return null;
        }

        /// <summary>
        /// Get voltage drop value for a specific size from the table
        /// </summary>
        private static double GetVoltageDropForSize(Dictionary<double, double> voltageDropTable, double size)
        {
            if (size <= 0 || voltageDropTable == null || !voltageDropTable.Any())
                return 0;

            if (voltageDropTable.TryGetValue(size, out double exactValue))
            {
                return exactValue;
            }

            // Interpolate inversely with cross-sectional area (R ~ 1/A) between neighbors,
            // or fall back conservatively to smaller conductor resistance rather than optimistic larger sizes.
            var smallerSizes = voltageDropTable.Keys.Where(k => k < size).OrderBy(k => k).ToList();
            var largerSizes = voltageDropTable.Keys.Where(k => k > size).OrderBy(k => k).ToList();

            if (smallerSizes.Any() && largerSizes.Any())
            {
                double s1 = smallerSizes.Last();
                double s2 = largerSizes.First();
                double inv1 = 1.0 / s1;
                double inv2 = 1.0 / s2;
                double invSize = 1.0 / size;
                double t = (invSize - inv1) / (inv2 - inv1);
                return voltageDropTable[s1] + t * (voltageDropTable[s2] - voltageDropTable[s1]);
            }

            if (largerSizes.Any())
            {
                double minSize = largerSizes.First();
                return voltageDropTable[minSize] * (minSize / size);
            }

            double maxSize = smallerSizes.Last();
            Console.WriteLine($"Warning: Requested size {size} sq.mm exceeds available data, using conservative {maxSize} sq.mm");
            return voltageDropTable[maxSize];
        }

        /// <summary>
        /// Determines whether a downstream SLD item is a pure lighting circuit (IS 732:2019: 3% VD limit vs 5% power/other).
        /// </summary>
        public static bool IsLightingLoad(Models.CanvasItem? item)
        {
            if (item == null || string.IsNullOrWhiteSpace(item.Name))
                return false;

            string name = item.Name.Trim();
            if (name.Contains("Point Switch Board", StringComparison.OrdinalIgnoreCase) ||
                name.Contains("Avg. 5A Switch Board", StringComparison.OrdinalIgnoreCase) ||
                name.Contains("Bulb", StringComparison.OrdinalIgnoreCase) ||
                name.Contains("Tube Light", StringComparison.OrdinalIgnoreCase) ||
                name.Contains("LED", StringComparison.OrdinalIgnoreCase) ||
                name.Contains("Lighting", StringComparison.OrdinalIgnoreCase) ||
                name.Contains("Call Bell", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }

            if (item.Properties != null && item.Properties.Any())
            {
                var p = item.Properties.First();
                if (p.TryGetValue("Description", out var desc) &&
                    desc.Contains("light", StringComparison.OrdinalIgnoreCase) &&
                    !desc.Contains("power", StringComparison.OrdinalIgnoreCase))
                {
                    return true;
                }
            }

            return false;
        }

        /// <summary>
        /// Returns IS 732:2019 allowed cumulative voltage drop % for the given load category
        /// (3.0% for lighting circuits, 5.0% for power/other circuits).
        /// </summary>
        public static double GetAllowedVoltageDropPercentage(Models.CanvasItem? loadItem, double explicitOverride = -1)
        {
            if (explicitOverride > 0)
                return explicitOverride;

            if (IsLightingLoad(loadItem))
                return ApplicationSettings.Instance.MaxLightingVoltageDropPercentage > 0
                    ? ApplicationSettings.Instance.MaxLightingVoltageDropPercentage
                    : 3.0;

            return ApplicationSettings.Instance.MaxPowerVoltageDropPercentage > 0
                ? ApplicationSettings.Instance.MaxPowerVoltageDropPercentage
                : (ApplicationSettings.Instance.MaxVoltageDropPercentage > 0
                    ? ApplicationSettings.Instance.MaxVoltageDropPercentage
                    : 5.0);
        }

        /// <summary>
        /// Check if a cable/wire size meets voltage drop requirements
        /// </summary>
        /// <param name="conductor">Conductor material</param>
        /// <param name="size">Cable/wire size in sq.mm</param>
        /// <param name="current">Current in amperes</param>
        /// <param name="length">Length in metres</param>
        /// <param name="isThreePhase">True for 3-phase system, false for single-phase</param>
        /// <param name="maxAllowedVoltageDropPercent">Maximum allowed voltage drop as percentage (uses user setting if not specified)</param>
        /// <param name="supplyVoltage">Supply voltage (default 230V for single-phase, 415V for 3-phase)</param>
        /// <param name="isWire">True for wire, false for cable</param>
        /// <returns>True if voltage drop is acceptable</returns>
        public static bool CheckVoltageDropCompliance(string conductor, double size, double current, double length,
            bool isThreePhase = false, double maxAllowedVoltageDropPercent = -1, double supplyVoltage = -1, bool isWire = false, double powerFactor = 0.85)
        {
            if (!ApplicationSettings.Instance.VoltageDropEnabled)
            {
                return true; // Always compliant if voltage drop calculation is disabled
            }

            // Use user setting if no specific limit provided (IS 732:2019: 5.0% power/general default)
            if (maxAllowedVoltageDropPercent <= 0)
            {
                maxAllowedVoltageDropPercent = ApplicationSettings.Instance.MaxPowerVoltageDropPercentage > 0
                    ? ApplicationSettings.Instance.MaxPowerVoltageDropPercentage
                    : ApplicationSettings.Instance.MaxVoltageDropPercentage;
            }

            // Set default supply voltage based on phase type
            if (supplyVoltage <= 0)
            {
                supplyVoltage = isThreePhase ? 415.0 : 230.0;
            }

            double voltageDropVolts;
            
            if (isWire)
            {
                voltageDropVolts = CalculateWireVoltageDrop(conductor, size, current, length, isThreePhase, powerFactor);
            }
            else
            {
                voltageDropVolts = CalculateCableVoltageDrop(conductor, size, current, length, isThreePhase, powerFactor);
            }

            double maxAllowedVoltageDrop = supplyVoltage * (maxAllowedVoltageDropPercent / 100.0);
            bool isCompliant = voltageDropVolts <= maxAllowedVoltageDrop;

            if (!isCompliant)
            {
                string phaseType = isThreePhase ? "3-phase" : "Single-phase";
                Console.WriteLine($"Voltage drop compliance check failed ({phaseType}): {voltageDropVolts:F3}V exceeds maximum allowed {maxAllowedVoltageDrop:F3}V ({maxAllowedVoltageDropPercent}%)");
            }

            return isCompliant;
        }

        /// <summary>
        /// Check if a cable/wire size meets voltage drop requirements (legacy method with coreCategory)
        /// </summary>
        public static bool CheckVoltageDropCompliance(string conductor, double size, double current, double length, 
            double maxAllowedVoltageDropPercent, double supplyVoltage, bool isWire, string coreCategory)
        {
            // Map coreCategory to isThreePhase
            bool isThreePhase = coreCategory != null && 
                (coreCategory.Contains("3", StringComparison.OrdinalIgnoreCase) || 
                 coreCategory.Contains("4", StringComparison.OrdinalIgnoreCase) ||
                 coreCategory.Contains("Multi", StringComparison.OrdinalIgnoreCase));
            
            return CheckVoltageDropCompliance(conductor, size, current, length, isThreePhase, maxAllowedVoltageDropPercent, supplyVoltage, isWire);
        }
    }
}
