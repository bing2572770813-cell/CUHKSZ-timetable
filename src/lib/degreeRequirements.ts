import { GENERATED_MAJOR_PLANS, GENERATED_MINOR_PLANS } from "./degreeRequirements.generated";

export type ModuleCategory =
  "school-package" | "major-core" | "major-elective" | "minor-core" | "minor-elective";

export interface CourseRequirementItem {
  code: string;
  nameEn: string;
  nameZh: string;
  credits: number;
  category: ModuleCategory;
  note?: string;
}

export interface ModuleRule {
  id: ModuleCategory;
  label: string;
  requiredCredits: number;
  estimatedCourseCredits?: number;
  ruleHint?: string;
}

export interface ProgramPlan {
  id: string;
  name: string;
  type: "major" | "minor";
  schemeCreditsRequired: number;
  universityTotalReference?: number;
  /** 由 PDF 文件名生成的骨架方案：只有占位课程，不能参与修读进度计算，也不出现在选择器里。 */
  placeholder?: boolean;
  modules: ModuleRule[];
  courses: CourseRequirementItem[];
}

/**
 * 骨架方案由 PDF 文件名生成，只有占位课程：显式标记为主，课程代码前缀兜底
 * （旧数据没有这个标记时，也不会把 TODO 方案放进选择器或运行时清单）。
 */
export function isCompletePlan(plan: ProgramPlan): boolean {
  return (
    plan.placeholder !== true && !plan.courses.some((course) => course.code.startsWith("TODO-"))
  );
}

const MANUAL_MAJOR_PLANS: ProgramPlan[] = [
  {
    id: "cse-2026",
    name: "Computer Science and Engineering 計算機科學與技術 (2026-27+)",
    type: "major",
    schemeCreditsRequired: 70,
    universityTotalReference: 120,
    modules: [
      {
        id: "school-package",
        label: "1. 學院課程 School Package",
        requiredCredits: 23,
        estimatedCourseCredits: 3,
        ruleHint: "CSC1001+1002 或 CSC1003+1004 二選一；STA2001/2001H 二選一",
      },
      {
        id: "major-core",
        label: "2. 必修科目 Major Required Courses",
        requiredCredits: 20,
        estimatedCourseCredits: 3,
        ruleHint: "CSC3001, 3060, 3200, 3150, 4120/4120H, DDA3020/3020H",
      },
      {
        id: "major-elective",
        label: "3. 選修科目 Major Elective Courses",
        requiredCredits: 27,
        estimatedCourseCredits: 3,
        ruleHint: "共 27 學分，其中 (a) 組不少於 18 學分，其餘 9 學分可從 (a) 或 (b) 任選",
      },
    ],
    courses: [
      // School Package
      {
        code: "CSC1001",
        nameEn: "Introduction to Computer Science: Programming Methodology",
        nameZh: "計算機科學導論：程序設計方法",
        credits: 3,
        category: "school-package",
        note: "與 CSC1003 二選一",
      },
      {
        code: "CSC1002",
        nameEn: "Computational Laboratory",
        nameZh: "計算機實驗",
        credits: 1,
        category: "school-package",
        note: "與 CSC1004 二選一",
      },
      {
        code: "CSC1003",
        nameEn: "Introduction to Computer Science and Java Programming",
        nameZh: "計算機科學與Java程序設計導論",
        credits: 3,
        category: "school-package",
        note: "與 CSC1001 二選一",
      },
      {
        code: "CSC1004",
        nameEn: "Computational Laboratory Using Java",
        nameZh: "Java程序設計實驗",
        credits: 1,
        category: "school-package",
        note: "與 CSC1002 二選一",
      },
      {
        code: "DDA1000",
        nameEn: "Freshmen Induction and Academic Planning",
        nameZh: "新生啟導與學業規劃",
        credits: 1,
        category: "school-package",
      },
      {
        code: "DDA2001",
        nameEn: "Introduction to Data Science",
        nameZh: "數據科學基礎",
        credits: 3,
        category: "school-package",
      },
      {
        code: "MAT1001",
        nameEn: "Calculus I",
        nameZh: "微積分(一)",
        credits: 3,
        category: "school-package",
      },
      {
        code: "MAT1002",
        nameEn: "Calculus II",
        nameZh: "微積分(二)",
        credits: 3,
        category: "school-package",
      },
      {
        code: "MAT2041",
        nameEn: "Linear Algebra and Applications",
        nameZh: "線性代數與應用",
        credits: 3,
        category: "school-package",
      },
      {
        code: "PHY1001",
        nameEn: "Mechanics",
        nameZh: "力學",
        credits: 3,
        category: "school-package",
      },
      {
        code: "STA2001",
        nameEn: "Probability and Statistics I",
        nameZh: "概率及統計(一)",
        credits: 3,
        category: "school-package",
        note: "可選 STA2001H",
      },
      {
        code: "STA2001H",
        nameEn: "Honours Probability and Statistics I",
        nameZh: "概率及統計榮譽課程(一)",
        credits: 3,
        category: "school-package",
      },

      // Major Required
      {
        code: "CSC3001",
        nameEn: "Discrete Mathematics",
        nameZh: "離散數學",
        credits: 3,
        category: "major-core",
      },
      {
        code: "CSC3060",
        nameEn: "Introduction to Computer Systems",
        nameZh: "計算機系統導論",
        credits: 4,
        category: "major-core",
      },
      {
        code: "CSC3150",
        nameEn: "Operating System",
        nameZh: "操作系統",
        credits: 3,
        category: "major-core",
      },
      {
        code: "CSC3200",
        nameEn: "Data Structures and Advanced Programming",
        nameZh: "數據結構與高級程序設計",
        credits: 4,
        category: "major-core",
      },
      {
        code: "CSC4120",
        nameEn: "Design and Analysis of Algorithms",
        nameZh: "算法設計及分析",
        credits: 3,
        category: "major-core",
        note: "可選 CSC4120H",
      },
      {
        code: "DDA3020",
        nameEn: "Machine Learning",
        nameZh: "機器學習",
        credits: 3,
        category: "major-core",
        note: "可選 DDA3020H",
      },

      // Major Elective
      {
        code: "CSC2003",
        nameEn: "Introduction to Java Programming",
        nameZh: "Java程序設計導論",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "CSC3002",
        nameEn: "C/C++ Programming",
        nameZh: "C/C++程序設計",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "CSC3120",
        nameEn: "Principles of Programming Languages",
        nameZh: "程序設計語言原理",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "CSC3170",
        nameEn: "Database System",
        nameZh: "數據庫系統",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "CSC3180",
        nameEn: "Fundamentals of Artificial Intelligence",
        nameZh: "人工智能之基本原理",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "CSC4001",
        nameEn: "Software Engineering",
        nameZh: "軟件工程",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "CSC4100",
        nameEn: "Natural Language Processing",
        nameZh: "自然語言處理",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "DDA4080",
        nameEn: "Capstone Project",
        nameZh: "畢業設計",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "DDA4220",
        nameEn: "Deep Learning and Applications",
        nameZh: "深度學習與應用",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "ECE4016",
        nameEn: "Computer Networks",
        nameZh: "計算機網絡",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "FIN3380",
        nameEn: "Financial Data Analysis with AI Tools",
        nameZh: "金融數據分析與AI工具",
        credits: 3,
        category: "major-elective",
        note: "Group (b)",
      },
      {
        code: "STA3005",
        nameEn: "Statistical Computing",
        nameZh: "統計計算",
        credits: 3,
        category: "major-elective",
        note: "Group (b)",
      },
    ],
  },
  {
    id: "econ-biz-2026",
    name: "Economics - Business Economics 經濟學（商務經濟學專修）",
    type: "major",
    schemeCreditsRequired: 69,
    universityTotalReference: 120,
    modules: [
      {
        id: "school-package",
        label: "1. 學院課程 Required School Package",
        requiredCredits: 27,
        estimatedCourseCredits: 3,
      },
      {
        id: "major-core",
        label: "2. 必修科目 Major Required Courses",
        requiredCredits: 21,
        estimatedCourseCredits: 3,
      },
      {
        id: "major-elective",
        label: "3. 選修科目 Major Elective Courses",
        requiredCredits: 21,
        estimatedCourseCredits: 3,
        ruleHint: "至少 12 學分來自 ECO 開頭科目；2027-28 第一學期前修讀 ECO3390 為 2 學分",
      },
    ],
    courses: [
      // School Package
      {
        code: "ACT2111",
        nameEn: "Introductory Financial Accounting",
        nameZh: "財務會計導論",
        credits: 3,
        category: "school-package",
      },
      {
        code: "ACT4253",
        nameEn: "Business Ethics and Corporate Social Responsibility",
        nameZh: "商業道德與企業社會責任",
        credits: 3,
        category: "school-package",
      },
      {
        code: "DMS2030",
        nameEn: "Operations Management",
        nameZh: "運營管理",
        credits: 3,
        category: "school-package",
      },
      {
        code: "ECO2011",
        nameEn: "Introductory Microeconomics",
        nameZh: "微觀經濟學導論",
        credits: 3,
        category: "school-package",
      },
      {
        code: "ECO2121H",
        nameEn: "Honours Introductory Statistics",
        nameZh: "統計學導論榮譽課程",
        credits: 3,
        category: "school-package",
        note: "通過 STA2001/2001H 可豁免",
      },
      {
        code: "FIN2010",
        nameEn: "Financial Management",
        nameZh: "財務管理",
        credits: 3,
        category: "school-package",
      },
      {
        code: "MGT2020",
        nameEn: "Principles of Management",
        nameZh: "管理原理",
        credits: 3,
        category: "school-package",
      },
      {
        code: "MIS2051",
        nameEn: "Intelligent Business Technologies: An Introduction",
        nameZh: "智能商務技術：概論",
        credits: 3,
        category: "school-package",
      },
      {
        code: "MKT2010",
        nameEn: "Marketing Management",
        nameZh: "市場管理",
        credits: 3,
        category: "school-package",
      },

      // Major Required
      {
        code: "ECO2021",
        nameEn: "Introductory Macroeconomics",
        nameZh: "宏觀經濟學導論",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3011",
        nameEn: "Intermediate Microeconomics",
        nameZh: "中級微觀經濟學",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3021",
        nameEn: "Intermediate Macroeconomics",
        nameZh: "中級宏觀經濟學",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3080",
        nameEn: "Machine Learning for Business",
        nameZh: "商業運用中的機器學習",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3090",
        nameEn: "Machine Learning for Financial Economics",
        nameZh: "機器學習與金融經濟學",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3121",
        nameEn: "Introductory Econometrics",
        nameZh: "計量經濟學導論",
        credits: 3,
        category: "major-core",
      },
      {
        code: "MAT1001",
        nameEn: "Calculus I",
        nameZh: "微積分(一)",
        credits: 3,
        category: "major-core",
      },

      // Major Elective
      {
        code: "ECO3110",
        nameEn: "Behavioral Economics",
        nameZh: "行為經濟學",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3150",
        nameEn: "Digital Economics: Theory and Applications",
        nameZh: "數字經濟學：理論與應用",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3160",
        nameEn: "Game Theory and Business Strategy",
        nameZh: "博弈論與商業戰略",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3211",
        nameEn: "Quantitative Methods for Policy Evaluation",
        nameZh: "政策評估的計量方法",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3390",
        nameEn: "Directed Reading in Economics",
        nameZh: "經濟學指導閱讀",
        credits: 2,
        category: "major-elective",
        note: "2027-28 第一學期前修讀為 2 學分",
      },
      {
        code: "ECO3430",
        nameEn: "Public Finance",
        nameZh: "財政學",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3610",
        nameEn: "International Trade",
        nameZh: "國際貿易",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3710",
        nameEn: "China Economy",
        nameZh: "中國經濟",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO4121",
        nameEn: "Intermediate Econometrics",
        nameZh: "中級計量經濟學",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "FIN4210",
        nameEn: "Corporate Finance",
        nameZh: "公司金融學",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "MAT2040",
        nameEn: "Linear Algebra",
        nameZh: "線性代數",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "STA3010",
        nameEn: "Regression Analysis",
        nameZh: "迴歸分析",
        credits: 3,
        category: "major-elective",
      },
    ],
  },
  {
    id: "econ-sci-2026",
    name: "Economics - Economic Science (Honours) 經濟學（經濟科學榮譽方向）",
    type: "major",
    schemeCreditsRequired: 63,
    universityTotalReference: 120,
    modules: [
      {
        id: "school-package",
        label: "1. 學院課程 Required School Package",
        requiredCredits: 6,
        estimatedCourseCredits: 3,
      },
      {
        id: "major-core",
        label: "2. 必修科目 Major Required Courses",
        requiredCredits: 36,
        estimatedCourseCredits: 3,
      },
      {
        id: "major-elective",
        label: "3. 選修科目 Major Elective Courses",
        requiredCredits: 21,
        estimatedCourseCredits: 3,
      },
    ],
    courses: [
      // School Package
      {
        code: "ECO3011",
        nameEn: "Intermediate Microeconomics",
        nameZh: "中級微觀經濟學",
        credits: 3,
        category: "school-package",
      },
      {
        code: "STA2001",
        nameEn: "Probability and Statistics I",
        nameZh: "概率及統計(一)",
        credits: 3,
        category: "school-package",
        note: "可選 STA2001H",
      },

      // Major Required
      {
        code: "BMA2010",
        nameEn: "Programming for Business",
        nameZh: "商業編程",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3021",
        nameEn: "Intermediate Macroeconomics",
        nameZh: "中級宏觀經濟學",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3080",
        nameEn: "Machine Learning for Business",
        nameZh: "商業運用中的機器學習",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3090",
        nameEn: "Machine Learning for Financial Economics",
        nameZh: "機器學習與金融經濟學",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3121",
        nameEn: "Introductory Econometrics",
        nameZh: "計量經濟學導論",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3211",
        nameEn: "Quantitative Methods for Policy Evaluation",
        nameZh: "政策評估的計量方法",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO4121",
        nameEn: "Intermediate Econometrics",
        nameZh: "中級計量經濟學",
        credits: 3,
        category: "major-core",
      },
      {
        code: "MAT1001",
        nameEn: "Calculus I",
        nameZh: "微積分(一)",
        credits: 3,
        category: "major-core",
      },
      {
        code: "MAT1002B",
        nameEn: "Calculus II (B)",
        nameZh: "微積分(二)(B)",
        credits: 3,
        category: "major-core",
        note: "通過 MAT1002 可豁免",
      },
      {
        code: "MAT2040",
        nameEn: "Linear Algebra",
        nameZh: "線性代數",
        credits: 3,
        category: "major-core",
      },
      {
        code: "SME4001",
        nameEn: "Honours Thesis",
        nameZh: "榮譽論文",
        credits: 3,
        category: "major-core",
      },
      {
        code: "STA2002",
        nameEn: "Probability and Statistics II",
        nameZh: "概率及統計(二)",
        credits: 3,
        category: "major-core",
        note: "可選 STA2002H",
      },

      // Major Elective
      {
        code: "ECO3160",
        nameEn: "Game Theory and Business Strategy",
        nameZh: "博弈論與商業戰略",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3430",
        nameEn: "Public Finance",
        nameZh: "財政學",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3650",
        nameEn: "Development Economics",
        nameZh: "發展經濟學",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO4001",
        nameEn: "Environmental Economics and Policy",
        nameZh: "環境經濟學與政策",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "MAT3007",
        nameEn: "Optimization",
        nameZh: "最優化",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "MAT3280",
        nameEn: "Probability Theory",
        nameZh: "概率論",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "STA3020",
        nameEn: "Statistical Inference",
        nameZh: "統計推斷",
        credits: 3,
        category: "major-elective",
      },
    ],
  },
];

const MANUAL_MINOR_PLANS: ProgramPlan[] = [
  {
    id: "none",
    name: "無副修 No Minor",
    type: "minor",
    schemeCreditsRequired: 0,
    modules: [],
    courses: [],
  },
  {
    id: "urm-2023",
    name: "Minor in Urban Management 城市管理副修 (2023-24+)",
    type: "minor",
    schemeCreditsRequired: 18,
    modules: [
      {
        id: "minor-core",
        label: "1. 副修必修科目 Minor Required Courses",
        requiredCredits: 9,
        estimatedCourseCredits: 3,
        ruleHint: "URM2010, URM2040, URM3010",
      },
      {
        id: "minor-elective",
        label: "2. 副修選修科目 Minor Elective Courses",
        requiredCredits: 9,
        estimatedCourseCredits: 3,
        ruleHint: "選修 9 學分，其中至少 3 學分為 3000+ 程度及 3 學分為 4000 程度",
      },
    ],
    courses: [
      // Required (9 units)
      {
        code: "URM2010",
        nameEn: "Cities, Society and Environment",
        nameZh: "城市、社會與環境",
        credits: 3,
        category: "minor-core",
      },
      {
        code: "URM2040",
        nameEn: "Principles and Application of GIS in Urban Management",
        nameZh: "城市管理地理信息系統的原理和應用",
        credits: 3,
        category: "minor-core",
      },
      {
        code: "URM3010",
        nameEn: "Urban Sustainability",
        nameZh: "城市可持續性",
        credits: 3,
        category: "minor-core",
      },

      // Elective (9 units total, >=3 units at 3000+, >=3 units at 4000)
      {
        code: "GEB2503",
        nameEn: "Smart City Fundamentals",
        nameZh: "智慧城市初探",
        credits: 3,
        category: "minor-elective",
        note: "2000 程度",
      },
      {
        code: "GEB3201",
        nameEn: "Global Environmental Challenges",
        nameZh: "全球環境挑戰",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "GEC2111",
        nameEn: "Social History of Guangdong-Hong Kong-Macao Greater Bay Area",
        nameZh: "粵港澳大灣區社會史",
        credits: 3,
        category: "minor-elective",
        note: "2000 程度",
      },
      {
        code: "GEC2114",
        nameEn: "The History of Hong Kong",
        nameZh: "香港歷史",
        credits: 3,
        category: "minor-elective",
        note: "2000 程度",
      },
      {
        code: "GEC3104",
        nameEn: "Tradition and Modernity: Cities in Chinese History",
        nameZh: "傳統與現代：明清以來的中國城市史",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "GLB3060",
        nameEn: "Global Change and Environmental Sustainability",
        nameZh: "全球變化與環境可持續性",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "URM2020",
        nameEn: "Urban Economics",
        nameZh: "城市經濟學",
        credits: 3,
        category: "minor-elective",
        note: "2000 程度",
      },
      {
        code: "URM2110",
        nameEn: "Introduction to Urban Remote Sensing",
        nameZh: "城市遙感簡介",
        credits: 3,
        category: "minor-elective",
        note: "2000 程度",
      },
      {
        code: "URM3020",
        nameEn: "Research Methods for Urban Studies",
        nameZh: "城市學研究方法",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "URM3030",
        nameEn: "Urban Environmental Management and Policy",
        nameZh: "城市環境管理與政策",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "URM3110",
        nameEn: "Urban History and Culture",
        nameZh: "城市歷史與文化學",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "URM3120",
        nameEn: "Population, Urbanization and Sustainability",
        nameZh: "人口、城市化與可持續性",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "URM3130",
        nameEn: "Globalization and Cities",
        nameZh: "全球化與城市",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "URM4010",
        nameEn: "Smart Cities and Management",
        nameZh: "智慧城市管理",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4020",
        nameEn: "Urban Data and Informatics",
        nameZh: "城市數據與分析學",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4030",
        nameEn: "Urban Management and Public Policy",
        nameZh: "城市管理與公共政策",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4110",
        nameEn: "Urban Security and Risk Management",
        nameZh: "城市安全與風險管理",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4120",
        nameEn: "Urban Housing and Land Market",
        nameZh: "城市住房與土地市場",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4130",
        nameEn: "Urban Transportation System",
        nameZh: "城市交通運輸系統",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4140",
        nameEn: "Regional Development of the Guangdong-Hong Kong-Macao Greater Bay Area",
        nameZh: "粵港澳大灣區區域發展",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4150",
        nameEn: "Urban Spatial Analysis and Modeling",
        nameZh: "城市空間分析與建模",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4160",
        nameEn: "Special Topics in Urban Studies and Management",
        nameZh: "城市研究與管理專題",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
    ],
  },
];

const MANUAL_MAJOR_IDS = new Set(MANUAL_MAJOR_PLANS.map((p) => p.id));
const MANUAL_MINOR_IDS = new Set(MANUAL_MINOR_PLANS.map((p) => p.id));

const EXTRA_MAJOR_PLANS: ProgramPlan[] = GENERATED_MAJOR_PLANS.filter((plan) => {
  if (!isCompletePlan(plan)) return false;
  if (MANUAL_MAJOR_IDS.has(plan.id)) return false;
  const key = plan.name.toLowerCase();
  if (key.includes("study scheme - cse ") || key.includes("study scheme - econ ")) {
    return false;
  }
  return true;
});

const EXTRA_MINOR_PLANS: ProgramPlan[] = GENERATED_MINOR_PLANS.filter(
  (plan) => isCompletePlan(plan) && !MANUAL_MINOR_IDS.has(plan.id),
);

export const MAJOR_PLANS: ProgramPlan[] = [...MANUAL_MAJOR_PLANS, ...EXTRA_MAJOR_PLANS];

export const MINOR_PLANS: ProgramPlan[] = [...MANUAL_MINOR_PLANS, ...EXTRA_MINOR_PLANS];

export const DEMO_PROGRESS_PRESET = {
  majorId: "econ-biz-2026",
  minorId: "urm-2023",
  completedCodes: ["ACT2111", "ECO2011", "MAT1001", "ECO2021", "ECO3011", "URM2010", "URM2040"],
};
