import React, { useState, useEffect } from 'react';
import { Form, Input, Select, Button, Card, Spin, message, Switch, InputNumber, Divider } from 'antd';
import { InfoCircleOutlined } from '@ant-design/icons';
import axios from 'axios';

type GatewayProvider = 'wppconnect' | 'smsgatehub' | 'venom' | 'baileys' | 'custom';

interface UnofficialConfig {
  enabled: boolean;
  provider: GatewayProvider;
  displayName: string;
  baseUrl: string;
  session: string;
  apiKey?: string;
  hmacSecret?: string;
  dailySendLimit: number;
  costPerMessage: number;
  autoReconnect: boolean;
  healthCheckIntervalSec: number;
}

const PROVIDER_INFO: Record<GatewayProvider, { label: string; docs?: string; note: string }> = {
  wppconnect: {
    label: 'WPPConnect / WA-Automate',
    docs: 'https://github.com/wppconnect-team/wppconnect-server',
    note: 'Most common. Node.js gateway using Baileys under the hood.',
  },
  smsgatehub: {
    label: 'SMS Gate Hub',
    docs: 'https://smsgatehub.com',
    note: 'Hosted unofficial WhatsApp gateway service.',
  },
  venom: {
    label: 'Venom / Baileys Wrapper',
    docs: 'https://github.com/orkestral/venom',
    note: 'Self-hosted venom-bot style REST wrapper.',
  },
  baileys: {
    label: 'Baileys REST Wrapper',
    docs: 'https://github.com/WhiskeySockets/Baileys',
    note: 'Direct Baileys WebSocket wrapped in HTTP.',
  },
  custom: {
    label: 'Custom / Generic',
    note: 'Configure your own API endpoint paths.',
  },
};

interface UnofficialGatewaySetupProps {
  businessId: string;
  onSave?: () => void;
}

export const UnofficialGatewaySetup: React.FC<UnofficialGatewaySetupProps> = ({
  businessId,
  onSave,
}) => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<UnofficialConfig | null>(null);
  const selectedProvider = Form.useWatch('provider', form);

  useEffect(() => {
    fetchConfig();
  }, [businessId]);

  const fetchConfig = async () => {
    try {
      setLoading(true);
      const res = await axios.get('/api/unofficial-whatsapp/config');
      if (res.data.success && res.data.data) {
        setConfig(res.data.data);
        form.setFieldsValue(res.data.data);
      }
    } catch (error) {
      console.error('Failed to fetch config:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (values: any) => {
    try {
      setSaving(true);
      const res = await axios.post('/api/unofficial-whatsapp/config', values);
      if (res.data.success) {
        message.success('Unofficial gateway configured successfully');
        setConfig(values);
        onSave?.();
      }
    } catch (error: any) {
      message.error(error.response?.data?.error || 'Failed to save configuration');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Spin />;

  return (
    <div className="space-y-6">
      <Card className="border-yellow-200 bg-yellow-50">
        <div className="flex gap-3">
          <InfoCircleOutlined className="text-yellow-600 text-lg flex-shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-yellow-900 mb-1">⚠️ Legal Warning</p>
            <p className="text-sm text-yellow-800">
              Unofficial WhatsApp gateways (WPPConnect, Venom, Baileys) violate Meta's Terms of Service. 
              Use at your own risk. Meta may ban accounts using these methods.
            </p>
          </div>
        </div>
      </Card>

      <Form
        form={form}
        layout="vertical"
        onFinish={handleSave}
        initialValues={{
          enabled: false,
          provider: 'wppconnect',
          displayName: 'My Gateway',
          session: 'bizzauto',
          dailySendLimit: 1000,
          costPerMessage: 0,
          autoReconnect: true,
          healthCheckIntervalSec: 60,
        }}
      >
        <Form.Item
          name="enabled"
          label="Enable Unofficial Gateway"
          valuePropName="checked"
        >
          <Switch />
        </Form.Item>

        <Divider />

        <Form.Item
          name="provider"
          label="Gateway Provider"
          rules={[{ required: true, message: 'Select a provider' }]}
        >
          <Select
            placeholder="Select provider"
            options={Object.entries(PROVIDER_INFO).map(([key, info]) => ({
              value: key,
              label: info.label,
            }))}
          />
        </Form.Item>

        {selectedProvider && (
          <Card size="small" className="mb-4 bg-blue-50 border-blue-200">
            <p className="text-sm mb-2">{PROVIDER_INFO[selectedProvider].note}</p>
            {PROVIDER_INFO[selectedProvider].docs && (
              <a 
                href={PROVIDER_INFO[selectedProvider].docs}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-600 text-sm hover:underline"
              >
                📖 View Documentation →
              </a>
            )}
          </Card>
        )}

        <Form.Item
          name="displayName"
          label="Display Name"
          rules={[{ required: true, message: 'Enter display name' }]}
        >
          <Input placeholder="e.g., My WhatsApp Gateway" />
        </Form.Item>

        <Form.Item
          name="baseUrl"
          label="Gateway Base URL"
          rules={[
            { required: true, message: 'Enter gateway URL' },
            { pattern: /^https?:\/\/.+/, message: 'Must be valid HTTP(S) URL' },
          ]}
        >
          <Input 
            placeholder="e.g., http://localhost:21465 or https://gateway.example.com"
            type="url"
          />
        </Form.Item>

        <Form.Item
          name="session"
          label="Session Name"
          rules={[{ required: true, message: 'Enter session name' }]}
        >
          <Input 
            placeholder="e.g., bizzauto (gateway uses this to identify your device)"
          />
        </Form.Item>

        <Form.Item
          name="apiKey"
          label="API Key (Optional)"
        >
          <Input.Password 
            placeholder="Gateway API key if required"
          />
        </Form.Item>

        <Form.Item
          name="hmacSecret"
          label="HMAC Secret (Optional)"
        >
          <Input.Password 
            placeholder="For signed requests"
          />
        </Form.Item>

        <Divider />

        <Form.Item
          name="dailySendLimit"
          label="Daily Send Limit"
          rules={[{ required: true, message: 'Enter daily limit' }]}
        >
          <InputNumber 
            min={1} 
            placeholder="1000"
            className="w-full"
          />
        </Form.Item>

        <Form.Item
          name="costPerMessage"
          label="Cost Per Message (INR)"
        >
          <InputNumber 
            min={0} 
            step={0.01}
            placeholder="0 (most gateways are free)"
            className="w-full"
          />
        </Form.Item>

        <Form.Item
          name="autoReconnect"
          label="Auto-Reconnect on Disconnect"
          valuePropName="checked"
        >
          <Switch />
        </Form.Item>

        <Form.Item
          name="healthCheckIntervalSec"
          label="Health Check Interval (seconds)"
        >
          <InputNumber 
            min={0}
            placeholder="60 (0 to disable)"
            className="w-full"
          />
        </Form.Item>

        <Form.Item>
          <Button type="primary" htmlType="submit" loading={saving} block>
            Save Configuration
          </Button>
        </Form.Item>
      </Form>

      {config && (
        <Card title="Current Configuration" size="small">
          <pre className="text-xs overflow-auto max-h-48 bg-gray-100 p-3 rounded">
            {JSON.stringify(config, null, 2)}
          </pre>
        </Card>
      )}
    </div>
  );
};

export default UnofficialGatewaySetup;
