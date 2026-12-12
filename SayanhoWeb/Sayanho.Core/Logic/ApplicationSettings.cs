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
        private static ApplicationSettings _current = new ApplicationSettings();
        
        public static ApplicationSettings Instance => _current;

        public static void SetCurrent(ApplicationSettings settings)
        {
            _current = settings;
        }

        public static double GetDiversificationFactor(string loadType)
        {
            return _current.DiversificationFactors.ContainsKey(loadType) 
                ? _current.DiversificationFactors[loadType] 
                : 1.0;
        }
    }
}
