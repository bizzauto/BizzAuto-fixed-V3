import React, { useState, useEffect } from 'react';
import { Radio, Card, Button, Spin, message } from 'antd';
import { PhoneOutlined, QrcodeOutlined, ApiOutlined } from '@ant-design/icons';
import axios from 'axios';

interface ConnectionModeInfo {
  activeMode: 'meta' | 'evolution' | 'unofficial';
  metaConfigured: boolean;
  evolutionConfigured: boolean;
  unofficialConfigured: boolean;
}

interface ConnectionModeSelectorProps {
  businessId: string;
  onModeChange?: (mode: string) => void;
}

export const ConnectionModeSelector: React.FC<ConnectionModeSelectorProps> = ({
  businessId,
  onModeChange,
}) => {
  const [info, setInfo] = useState<ConnectionModeInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [changing, setChanging] = useState(false);

  useEffect(() => {
    fetchStatus();
  }, [businessId]);

  const fetchStatus = async () => {
    try {
      setLoading(true);
      const res = await axios.get('/api/whatsapp/status');
      setInfo(res.data.data);
    } catch (error: any) {
      console.error('Failed to fetch status:', error);
      message.error('Failed to load WhatsApp status');
    } finally {
      setLoading(false);
    }
  };

  const handleModeChange = async (mode: string) => {
    try {
      setChanging(true);
      await axios.post('/api/whatsapp/connection-mode', { mode });
      message.success(`Switched to ${mode} mode`);
      await fetchStatus();
      onModeChange?.(mode);
    } catch (error: any) {
      message.error(error.response?.data?.error || 'Failed to change mode');
    } finally {
      setChanging(false);
    }
  };

  if (loading) return <Spin />;

  if (!info) {
    return (
      <Card className="border border-red-200 bg-red-50 p-4">
        <p className="text-red-700">⚠️ No WhatsApp provider configured</p>
      </Card>
    );
  }

  const modeOptions = [
    {
      value: 'meta',
      label: 'Meta Official API',
      description: 'Official WhatsApp Business API (requires approval)',
      icon: <PhoneOutlined className="text-blue-500" />,
      configured: info.metaConfigured,
    },
    {
      value: 'evolution',
      label: 'Evolution API',
      description: 'QR-code based, Web-scraping approach',
      icon: <QrcodeOutlined className="text-purple-500" />,
      configured: info.evolutionConfigured,
    },
    {
      value: 'unofficial',
      label: 'Third-party Gateway',
      description: 'WPPConnect, SMS Gate Hub, Venom, Baileys',
      icon: <ApiOutlined className="text-green-500" />,
      configured: info.unofficialConfigured,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="mb-4">
        <h3 className="text-lg font-semibold mb-2">WhatsApp Connection Mode</h3>
        <p className="text-gray-600 text-sm mb-4">
          Active Mode: <span className="font-bold capitalize text-blue-600">{info.activeMode}</span>
        </p>
      </div>

      <Radio.Group 
        value={info.activeMode} 
        onChange={(e) => handleModeChange(e.target.value)}
        disabled={changing}
        className="w-full"
      >
        <div className="space-y-3">
          {modeOptions.map((option) => (
            <Card
              key={option.value}
              hoverable
              className={`cursor-pointer border-2 transition-all ${
                info.activeMode === option.value
                  ? 'border-blue-500 bg-blue-50'
                  : 'border-gray-200 hover:border-blue-300'
              } ${!option.configured ? 'opacity-60' : ''}`}
              onClick={() => option.configured && !changing && handleModeChange(option.value)}
            >
              <div className="flex items-start gap-4">
                <Radio value={option.value} disabled={!option.configured || changing} />
                
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    {option.icon}
                    <span className="font-semibold">{option.label}</span>
                    {!option.configured && (
                      <span className="text-xs bg-yellow-100 text-yellow-700 px-2 py-1 rounded">
                        Not Configured
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-gray-600">{option.description}</p>
                </div>

                {info.activeMode === option.value && (
                  <span className="text-green-600 font-bold text-sm">✓ Active</span>
                )}
              </div>
            </Card>
          ))}
        </div>
      </Radio.Group>

      <div className="mt-6 p-4 bg-blue-50 border border-blue-200 rounded-lg">
        <p className="text-sm text-blue-900">
          <strong>Tip:</strong> You can configure multiple providers. The active mode determines which one is used for sending messages. If that provider fails, messages will retry with other configured providers.
        </p>
      </div>

      <Button 
        type="primary" 
        block 
        onClick={fetchStatus}
        loading={loading}
        className="mt-4"
      >
        Refresh Status
      </Button>
    </div>
  );
};

export default ConnectionModeSelector;
