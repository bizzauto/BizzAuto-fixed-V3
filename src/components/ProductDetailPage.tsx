import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Loader2, Package, ShoppingCart } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import apiClient from '../lib/api';
import { useToast } from './Toast';

interface Product {
  id: string;
  name: string;
  description?: string;
  price: number;
  compareAtPrice?: number;
  category?: string;
  quantity?: number;
  images?: string[];
  mainImage?: string;
  variants?: { id: string; name: string; price?: number; quantity: number }[];
}

export default function ProductDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { error: showError, success: showSuccess } = useToast();
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);

  const fetchProduct = useCallback(async () => {
    if (!id) return;
    try {
      setLoading(true);
      const response = await apiClient.get(`/ecommerce/products/${id}`);
      setProduct(response.data?.data || response.data);
    } catch (err: any) {
      showError(err.response?.data?.error || 'Product not found');
    } finally {
      setLoading(false);
    }
  }, [id, showError]);

  useEffect(() => { fetchProduct(); }, [fetchProduct]);

  const addToCart = async () => {
    if (!product) return;
    try {
      setAdding(true);
      await apiClient.post('/ecommerce/cart/items', { productId: product.id, quantity: 1 });
      showSuccess('Added to cart');
    } catch (err: any) {
      showError(err.response?.data?.error || 'Failed to add to cart');
    } finally {
      setAdding(false);
    }
  };

  if (loading) return <div className="min-h-[400px] flex items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={32} /></div>;

  if (!product) {
    return <div className="p-6 text-center"><p className="text-gray-600 mb-4">Product not found</p><button onClick={() => navigate('/my-account')} className="text-blue-600 hover:underline">Back to account</button></div>;
  }

  const image = product.mainImage || product.images?.[0];

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <header className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 px-4 sm:px-6 py-4">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate('/my-account')} className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700" aria-label="Back to account"><ArrowLeft size={20} /></button>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white truncate">Product details</h1>
        </div>
      </header>
      <main className="max-w-4xl mx-auto p-4 sm:p-6">
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden grid md:grid-cols-2">
          <div className="min-h-64 bg-gray-100 dark:bg-gray-700 flex items-center justify-center">
            {image ? <img src={image} alt={product.name} className="w-full h-full max-h-96 object-contain" /> : <Package size={64} className="text-gray-400" />}
          </div>
          <div className="p-5 sm:p-6">
            {product.category && <p className="text-sm text-gray-500 mb-2">{product.category}</p>}
            <h2 className="text-2xl font-bold text-gray-900 dark:text-white">{product.name}</h2>
            <p className="text-2xl font-semibold text-blue-600 mt-3">₹{product.price.toLocaleString('en-IN')}</p>
            {product.compareAtPrice && product.compareAtPrice > product.price && <p className="text-sm text-gray-400 line-through">₹{product.compareAtPrice.toLocaleString('en-IN')}</p>}
            {product.description && <p className="text-gray-600 dark:text-gray-300 mt-5 whitespace-pre-wrap">{product.description}</p>}
            <p className="text-sm text-gray-500 mt-5">{product.quantity === undefined ? 'Availability unavailable' : product.quantity > 0 ? `${product.quantity} in stock` : 'Out of stock'}</p>
            <button onClick={addToCart} disabled={adding || product.quantity === 0} className="mt-6 w-full flex items-center justify-center gap-2 py-3 bg-blue-600 text-white rounded-xl font-semibold hover:bg-blue-700 disabled:opacity-50">
              {adding ? <Loader2 size={18} className="animate-spin" /> : <ShoppingCart size={18} />} Add to cart
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
