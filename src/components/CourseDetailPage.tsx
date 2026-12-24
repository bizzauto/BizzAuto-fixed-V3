import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, BookOpen, ChevronDown, ChevronRight, Loader2 } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import apiClient from '../lib/api';

interface Lesson {
  id: string;
  title: string;
  description?: string;
  duration?: number;
}

interface CourseModule {
  id: string;
  title: string;
  description?: string;
  lessons: Lesson[];
}

interface Course {
  id: string;
  name: string;
  description?: string;
  thumbnail?: string;
  price: number;
  currency: string;
  accessType: string;
  isPublished: boolean;
  modules: CourseModule[];
}

export default function CourseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [course, setCourse] = useState<Course | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const fetchCourse = useCallback(async () => {
    if (!id) return;
    try {
      setLoading(true);
      const response = await apiClient.get(`/courses/${id}`);
      const data = response.data?.data || response.data;
      setCourse(data);
      setExpanded(Object.fromEntries((data?.modules || []).map((module: CourseModule) => [module.id, true])));
    } catch (err: any) {
      setError(err.response?.data?.error || 'Failed to load course');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { fetchCourse(); }, [fetchCourse]);

  if (loading) {
    return <div className="min-h-[400px] flex items-center justify-center"><Loader2 className="animate-spin text-blue-600" size={32} /></div>;
  }

  if (error || !course) {
    return (
      <div className="p-6 text-center">
        <p className="text-red-600 mb-4">{error || 'Course not found'}</p>
        <button onClick={() => navigate('/courses')} className="text-blue-600 hover:underline">Back to courses</button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <header className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 px-4 sm:px-6 py-4">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate('/courses')} className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700" aria-label="Back to courses">
            <ArrowLeft size={20} />
          </button>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white truncate">{course.name}</h1>
        </div>
      </header>

      <main className="max-w-4xl mx-auto p-4 sm:p-6 space-y-6">
        <section className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
          {course.thumbnail && <img src={course.thumbnail} alt="" className="w-full h-48 object-cover" />}
          <div className="p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <span className={`px-2 py-1 rounded-full text-xs font-medium ${course.isPublished ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600'}`}>
                {course.isPublished ? 'Published' : 'Draft'}
              </span>
              <span className="text-sm text-gray-500">{course.accessType} · {course.currency} {course.price}</span>
            </div>
            {course.description && <p className="text-gray-600 dark:text-gray-300">{course.description}</p>}
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2"><BookOpen size={20} /> Course content</h2>
          {course.modules.length === 0 ? (
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6 text-gray-500">No modules have been added yet.</div>
          ) : course.modules.map((module) => (
            <div key={module.id} className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700">
              <button onClick={() => setExpanded(prev => ({ ...prev, [module.id]: !prev[module.id] }))} className="w-full flex items-center justify-between gap-3 p-4 text-left">
                <span className="font-medium text-gray-900 dark:text-white">{module.title}</span>
                {expanded[module.id] ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
              </button>
              {expanded[module.id] && (
                <div className="border-t border-gray-100 dark:border-gray-700 px-4 pb-3">
                  {module.description && <p className="text-sm text-gray-500 py-3">{module.description}</p>}
                  {module.lessons.length === 0 ? <p className="text-sm text-gray-500 py-3">No lessons yet.</p> : module.lessons.map(lesson => (
                    <div key={lesson.id} className="flex items-center justify-between py-3 border-b last:border-0 border-gray-100 dark:border-gray-700">
                      <span className="text-sm text-gray-700 dark:text-gray-300">{lesson.title}</span>
                      {lesson.duration ? <span className="text-xs text-gray-500">{lesson.duration} min</span> : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
