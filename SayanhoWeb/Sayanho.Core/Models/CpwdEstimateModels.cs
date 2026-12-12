using System;
using System.Collections.Generic;

namespace Sayanho.Core.Models
{
    public class CpwdEstimateOptions
    {
        public string NameOfWork { get; set; } =
            "Electrical Installation Works as per CPWD DSR (E&M) 2025 & Indian Standards (IS 732:2019)";

        public string ReferenceMemo { get; set; } =
            "Ref: CPWD DSR (E&M) 2025 & Departmental Supplementary SoR 2026";

        public string ReportText { get; set; } =
            "This detailed estimate has been framed based on the approved Single Line Diagram (SLD) and floor plan loads, " +
            "conforming to CPWD General Specifications for Electrical Works Part-I/II (2023), IS 732:2019 voltage drop " +
            "compliance (<=3% lighting, <=5% power), and CEA Safety Regulations (30 mA RCCB/RCBO protection).";

        /// <summary>Regional CPWD Cost Index multiplier applied to DSR 2025 (P1) items only.</summary>
        public double CostIndexFactor { get; set; } = 1.0;

        /// <summary>Default CPWD Works Manual contingency percentage added below sub-total.</summary>
        public double ContingencyPercentage { get; set; } = 3.0;

        /// <summary>"CPWD_TaxInclusive" (default: P1 DSR + P2 Dept SoR x 1.1918) or "Dept_TaxExclusive".</summary>
        public string TaxParityMode { get; set; } = "CPWD_TaxInclusive";

        public bool IncludeEquipmentSITC { get; set; } = true;
        public string PreparedBy { get; set; } = "Junior Engineer (Electrical)";
        public string CheckedBy { get; set; } = "Assistant Engineer (Electrical)";
        public string ApprovedBy { get; set; } = "Executive Engineer (Electrical)";
    }

    public class CpwdRoomComponentCount
    {
        public string Type { get; set; } = string.Empty;
        public string Name { get; set; } = string.Empty;
        public int Count { get; set; }
        public double Wattage { get; set; }
    }

    public class CpwdRoomAllocationInput
    {
        public string FloorName { get; set; } = "Ground Floor";
        public string RoomName { get; set; } = string.Empty;
        public string RoomType { get; set; } = "other";
        public double AreaSqm { get; set; }
        public double AreaSqft { get; set; }
        public List<CpwdRoomComponentCount> Components { get; set; } = new();
    }

    public class CpwdEstimateRequest
    {
        public List<CanvasSheet> Sheets { get; set; } = new();
        public CpwdEstimateOptions? Options { get; set; }
        public List<CpwdRoomAllocationInput>? Rooms { get; set; }
    }

    public class CpwdEstimateSubHeadSummary
    {
        public string Code { get; set; } = string.Empty;
        public string Title { get; set; } = string.Empty;
        public int LineCount { get; set; }
        public double Subtotal { get; set; }
    }

    public class CpwdEstimateLineSummary
    {
        public string SubHeadCode { get; set; } = string.Empty;
        public string ItemName { get; set; } = string.Empty;
        public string Description { get; set; } = string.Empty;
        public double Quantity { get; set; }
        public string Unit { get; set; } = string.Empty;
        public double BasicRate { get; set; }
        public double FinalRate { get; set; }
        public double Amount { get; set; }
        public string Source { get; set; } = string.Empty;
    }

    public class CpwdEstimateSummary
    {
        public string NameOfWork { get; set; } = string.Empty;
        public string TaxParityMode { get; set; } = string.Empty;
        public double CostIndexFactor { get; set; }
        public double ContingencyPercentage { get; set; }
        public double SubTotal { get; set; }
        public double TaxAmount { get; set; }
        public double LwcAmount { get; set; }
        public double ContingencyAmount { get; set; }
        public double GrandTotal { get; set; }
        public double SayTotal { get; set; }
        public double Dsr2025Subtotal { get; set; }
        public double DeptSor2026Subtotal { get; set; }
        public int BoqLineCount { get; set; }
        public double TotalConnectedKw { get; set; }
        public double TotalDiversifiedKw { get; set; }
        public List<CpwdEstimateSubHeadSummary> SubHeads { get; set; } = new();
        public List<CpwdEstimateLineSummary> TopItems { get; set; } = new();
        public List<string> Warnings { get; set; } = new();
    }
}
