using System;
using System.Collections.Generic;
using Sayanho.Core.Models;

namespace Sayanho.Core.Logic
{
    public class EstimateItem
    {
        public string SlNo { get; set; } = string.Empty;
        public string Description { get; set; } = string.Empty;
        public List<Subrow> Subrows { get; set; } = new();
    }

    public class Subrow
    {
        public string SlNo { get; set; } = string.Empty;
        public string DefaultValues { get; set; } = string.Empty;
        public double Quantity { get; set; }
        public string Unit { get; set; } = string.Empty;
        public double Rate { get; set; }
        public double Amount { get; set; }
    }

    /// <summary>
    /// Core facade delegating estimate workbook creation to CpwdEstimateEngine.
    /// </summary>
    public class EstimateGenerator
    {
        private readonly CpwdEstimateEngine _engine = new();

        public byte[] GenerateEstimate(List<CanvasItem> canvasItems, List<Connector> connectors, CpwdEstimateOptions? options = null)
        {
            if ((canvasItems == null || canvasItems.Count == 0) && (connectors == null || connectors.Count == 0))
            {
                throw new ArgumentException("No items or connectors to process.");
            }

            var sheet = new CanvasSheet("SLD")
            {
                CanvasItems = canvasItems ?? new List<CanvasItem>(),
                StoredConnectors = connectors ?? new List<Connector>()
            };

            return _engine.GenerateEstimate(new CpwdEstimateRequest
            {
                Sheets = new List<CanvasSheet> { sheet },
                Options = options
            });
        }
    }
}
