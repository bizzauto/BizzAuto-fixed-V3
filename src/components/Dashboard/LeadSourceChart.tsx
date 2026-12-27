import React from 'react';
import { PieChart, Pie, Cell, Legend, Tooltip, ResponsiveContainer } from 'recharts';

interface LeadSourceChartProps {
  data: {
    facebook_ads: number;
    instagram_ads: number;
    whatsapp: number;
    zomato: number;
  };
}

export default function LeadSourceChart({ data }: LeadSourceChartProps) {
  const chartData = [
    { name: '📘 Facebook', value: data.facebook_ads, color: '#1877F2' },
    { name: '📷 Instagram', value: data.instagram_ads, color: '#E1306C' },
    { name: '💚 WhatsApp', value: data.whatsapp, color: '#25D366' },
    { name: '🍔 Zomato', value: data.zomato, color: '#E03C31' },
  ].filter(item => item.value > 0);

  const total = Object.values(data).reduce((a, b) => a + b, 0);

  if (total === 0) {
    return (
      <div className="flex items-center justify-center h-80 bg-gray-50 dark:bg-gray-800 rounded-lg border border-gray-100 dark:border-gray-700">
        <p className="text-gray-500 dark:text-gray-400">No leads data available</p>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-gray-800 p-6 rounded-lg border border-gray-100 dark:border-gray-700">
      <h3 className="text-lg font-bold mb-4 text-gray-900 dark:text-white">Lead Sources</h3>
      <ResponsiveContainer width="100%" height={300}>
        <PieChart>
          <Pie
            data={chartData}
            cx="50%"
            cy="50%"
            labelLine={false}
            label={({ name, value, percent }) => `${name} ${value} (${(percent * 100).toFixed(0)}%)`}
            outerRadius={100}
            fill="#8884d8"
            dataKey="value"
          >
            {chartData.map((entry, index) => (
              <Cell key={`cell-${index}`} fill={entry.color} />
            ))}
          </Pie>
          <Tooltip formatter={(value) => `${value} leads`} />
          <Legend />
        </PieChart>
      </ResponsiveContainer>
      
      {/* Stats below chart */}
      <div className="mt-6 grid grid-cols-2 md:grid-cols-4 gap-4">
        {chartData.map((item, idx) => (
          <div key={idx} className="text-center p-4 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
            <div className="text-2xl font-bold" style={{ color: item.color }}>
              {item.value}
            </div>
            <div className="text-sm text-gray-600 dark:text-gray-300">{item.name}</div>
            <div className="text-xs text-gray-500 dark:text-gray-400">
              {((item.value / total) * 100).toFixed(1)}%
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
