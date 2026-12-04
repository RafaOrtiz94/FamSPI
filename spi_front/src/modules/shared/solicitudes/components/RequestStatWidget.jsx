import React from 'react';
import { FiChevronRight } from 'react-icons/fi';

const RequestStatWidget = ({
 title,
 count,
 icon: Icon,
 color = "blue",
 onClick,
 loading = false
}) => {
 const colorClasses = {
 blue: "bg-blue-50 text-blue-600",
 purple: "bg-purple-50 text-purple-600",
 amber: "bg-amber-50 text-amber-600",
 emerald: "bg-emerald-50 text-emerald-600",
 indigo: "bg-indigo-50 text-indigo-600",
 orange: "bg-orange-50 text-orange-600",
 };

 return (
 <div
 onClick={onClick}
 className="group bg-white p-6 rounded-xl border border-gray-100 shadow-sm hover:shadow-md transition-all cursor-pointer relative overflow-hidden"
 >
 <div className="flex items-center justify-between mb-4">
 <div className={`p-3 rounded-lg ${colorClasses[color] || colorClasses.blue}`}>
 {Icon && <Icon className="w-6 h-6" />}
 </div>
 {loading ? (
 <div className="h-4 w-12 bg-gray-200 rounded animate-pulse" />
 ) : (
 <span className="text-sm font-medium text-gray-400 group-hover:text-gray-600 transition-colors flex items-center gap-1">
 Ver todo <FiChevronRight className="w-4 h-4" />
 </span>
 )}
 </div>

 <div>
 <h3 className="text-gray-500 text-sm font-medium mb-1">
 {title}
 </h3>
 {count !== undefined && (
 <p className="text-2xl font-bold text-gray-900">
 {loading ? "-" : count}
 </p>
 )}
 </div>
 </div>
 );
};

export default RequestStatWidget;
