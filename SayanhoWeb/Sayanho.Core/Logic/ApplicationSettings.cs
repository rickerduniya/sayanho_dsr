using System.Text.Json;

namespace Sayanho.Core.Logic
{
    public class ApplicationSettings
    {
        public double SafetyMarginPercentage { get; set; } = 25.0;
        public bool VoltageDropEnabled { get; set; } = true;
        public double MaxLightingVoltageDropPercentage { get; set; } = 3.0; // IS 732:2019
        public double MaxPowerVoltageDropPercentage { get; set; } = 5.0; // IS 732:2019
        public double MaxVoltageDropPercentage { get; set; } = 5.0; // Backward-compatible alias
        public double LightingSubCircuitMaxWatts { get; set; } = 800.0; // CPWD Gen Specs Part-I 2023
        public int LightingSubCircuitMaxPoints { get; set; } = 10;
        public double PowerSubCircuitMaxWatts { get; set; } = 3000.0;
        public int PowerSubCircuitMaxOutlets { get; set; } = 2;
        public bool Require30mARccbOnSocketCircuits { get; set; } = true; // IS 732:2019 / CEA Regs 2023
        public string TaxParityMode { get; set; } = "CPWD_TaxInclusive"; // "CPWD_TaxInclusive" or "Dept_TaxExclusive"
        public bool IncludeEquipmentSITC { get; set; } = true;
        public double ContingencyPercentage { get; set; } = 3.0; // CPWD Works Manual
        public double CostIndexFactor { get; set; } = 1.0; // 1.0 = Delhi base; e.g. 1.23 for regional cost index
        public Dictionary<string, double> DiversificationFactors { get; set; } = new Dictionary<string, double>();
        
        // Save Image settings
        public bool SaveImageInColor { get; set; } = true;
        public bool ShowCurrentValues { get; set; } = true;
        public bool ShowCableSpecs { get; set; } = true;

        // In a web app, we might store this in a database or a config file in a different location.
        // For now, we'll keep the static Load/Save logic but point to a relative path or let the API handle persistence.
        // We will make it a simple POCO for now and let the API Controller manage loading/saving.

        public ApplicationSettings()
        {
            var defaultLoadTypes = new[] {
                "LED Light", "BLDC Fan", "Ceiling Fan", "Exhaust Fan", "Wall Fan", "Pedestal Fan",
                "Fans (AC, Exhaust, Circulator)", "AC Ceiling Fan", "Air Circulator",
                "Window AC", "Split AC", "Cassette AC", "Air Conditioning",
                "Lifts", "Lighting Controls", "Power & Industrial Socket", "Fire Alarm System",
                "Bulb", "Tube Light", "Geyser", "Call Bell"
            };

            foreach (string loadType in defaultLoadTypes)
            {
                DiversificationFactors[loadType] = 1.0;
            }
        }
        
        // Static helper to simulate the global access pattern from the desktop app, 
        // but in a real web app this should be injected via DI.
        private static readonly AsyncLocal<ApplicationSettings?> _current = new();
        private static readonly ApplicationSettings _default = new();

        public static ApplicationSettings Instance => _current.Value ?? _default;

        public static void SetCurrent(ApplicationSettings settings)
        {
            _current.Value = settings ?? _default;
        }

        private static readonly Dictionary<string, double> PowerFactors = new(StringComparer.OrdinalIgnoreCase)
        {
            { "Air Conditioner", 0.85 },
            { "AC", 0.85 },
            { "Split AC", 0.85 },
            { "Window AC", 0.85 },
            { "Cassette AC", 0.85 },
            { "AHU", 0.85 },
            { "Chiller", 0.85 },
            { "Motor", 0.85 },
            { "Pump", 0.85 },
            { "Lift", 0.85 },
            { "Elevator", 0.85 },
            { "Lifts", 0.85 },
            { "UPS", 0.85 },
            { "APFC Panel", 0.99 },
            { "Ceiling Fan", 0.85 },
            { "Exhaust Fan", 0.85 },
            { "Heavy Duty Exhaust Fan", 0.85 },
            { "Air Circulator", 0.85 },
            { "BLDC Fan", 0.90 },
            { "Pedestal Fan", 0.85 },
            { "Wall Fan", 0.85 },
            { "LED Light", 0.90 },
            { "Tube Light", 0.90 },
            { "LED Tube", 0.90 },
            { "Batten Light", 0.90 },
            { "Downlighter", 0.90 },
            { "Street Light", 0.90 },
            { "Flood Light", 0.90 },
            { "Highbay Light", 0.90 },
            { "Bulkhead", 0.90 },
            { "Lighting", 0.90 },
            { "5A Socket", 0.85 },
            { "6A Socket", 0.85 },
            { "16A Socket", 0.85 },
            { "Power Socket", 0.85 },
            { "Point Switch Board", 0.85 },
            { "Bulb", 1.00 },
            { "Geyser", 1.00 },
            { "Water Heater", 1.00 },
            { "Heater", 1.00 }
        };

        /// <summary>
        /// Returns power factor cos(phi) for a load type (0.85 inductive/motor, 0.90 LED/BLDC, 1.0 resistive).
        /// </summary>
        public static double GetPowerFactor(string? loadType)
        {
            if (string.IsNullOrWhiteSpace(loadType))
                return 0.85;

            if (PowerFactors.TryGetValue(loadType, out double pf))
                return pf;

            foreach (var kvp in PowerFactors)
            {
                if (loadType.Contains(kvp.Key, StringComparison.OrdinalIgnoreCase))
                    return kvp.Value;
            }

            return 0.85;
        }

        public static double GetDiversificationFactor(string loadType)
        {
            var factors = Instance.DiversificationFactors;
            return factors.ContainsKey(loadType)
                ? factors[loadType]
                : 1.0;
        }
    }
}
