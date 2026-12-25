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
  /** Mutually-exclusive, cross-listed, honours, or exempting course codes that satisfy this requirement. */
  equivalentCodes?: readonly string[];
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

const MANUAL_MAJOR_PLANS: ProgramPlan[] = [
  {
    id: "cse-2026",
    name: "Computer Science and Engineering 计算机科学与技术 (2026-27+)",
    type: "major",
    schemeCreditsRequired: 70,
    universityTotalReference: 120,
    modules: [
      {
        id: "school-package",
        label: "1. 学院课程 School Package",
        requiredCredits: 23,
        estimatedCourseCredits: 3,
        ruleHint: "CSC1001+1002 或 CSC1003+1004 二选一；STA2001/2001H 二选一",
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
        label: "3. 选修科目 Major Elective Courses",
        requiredCredits: 27,
        estimatedCourseCredits: 3,
        ruleHint: "共 27 学分，其中 (a) 组不少于 18 学分，其余 9 学分可从 (a) 或 (b) 任选",
      },
    ],
    courses: [
      // School Package
      {
        code: "CSC1001",
        nameEn: "Introduction to Computer Science: Programming Methodology",
        nameZh: "计算机科学导论：程序设计方法",
        credits: 3,
        category: "school-package",
        note: "与 CSC1003 二选一",
        equivalentCodes: ["CSC1003"],
      },
      {
        code: "CSC1002",
        nameEn: "Computational Laboratory",
        nameZh: "计算机实验",
        credits: 1,
        category: "school-package",
        note: "与 CSC1004 二选一",
        equivalentCodes: ["CSC1004"],
      },
      {
        code: "CSC1003",
        nameEn: "Introduction to Computer Science and Java Programming",
        nameZh: "计算机科学与Java程序设计导论",
        credits: 3,
        category: "school-package",
        note: "与 CSC1001 二选一",
        equivalentCodes: ["CSC1001"],
      },
      {
        code: "CSC1004",
        nameEn: "Computational Laboratory Using Java",
        nameZh: "Java程序设计实验",
        credits: 1,
        category: "school-package",
        note: "与 CSC1002 二选一",
        equivalentCodes: ["CSC1002"],
      },
      {
        code: "DDA1000",
        nameEn: "Freshmen Induction and Academic Planning",
        nameZh: "新生启导与学业规划",
        credits: 1,
        category: "school-package",
      },
      {
        code: "DDA2001",
        nameEn: "Introduction to Data Science",
        nameZh: "数据科学基础",
        credits: 3,
        category: "school-package",
      },
      {
        code: "MAT1001",
        nameEn: "Calculus I",
        nameZh: "微积分(一)",
        credits: 3,
        category: "school-package",
      },
      {
        code: "MAT1002",
        nameEn: "Calculus II",
        nameZh: "微积分(二)",
        credits: 3,
        category: "school-package",
      },
      {
        code: "MAT2041",
        nameEn: "Linear Algebra and Applications",
        nameZh: "线性代数与应用",
        credits: 3,
        category: "school-package",
      },
      {
        code: "PHY1001",
        nameEn: "Mechanics",
        nameZh: "力学",
        credits: 3,
        category: "school-package",
      },
      {
        code: "STA2001",
        nameEn: "Probability and Statistics I",
        nameZh: "概率及统计(一)",
        credits: 3,
        category: "school-package",
        note: "可选 STA2001H",
        equivalentCodes: ["STA2001H"],
      },
      {
        code: "STA2001H",
        nameEn: "Honours Probability and Statistics I",
        nameZh: "概率及统计荣誉课程(一)",
        credits: 3,
        category: "school-package",
        equivalentCodes: ["STA2001"],
      },

      // Major Required
      {
        code: "CSC3001",
        nameEn: "Discrete Mathematics",
        nameZh: "离散数学",
        credits: 3,
        category: "major-core",
      },
      {
        code: "CSC3060",
        nameEn: "Introduction to Computer Systems",
        nameZh: "计算机系统导论",
        credits: 4,
        category: "major-core",
      },
      {
        code: "CSC3150",
        nameEn: "Operating System",
        nameZh: "操作系统",
        credits: 3,
        category: "major-core",
      },
      {
        code: "CSC3200",
        nameEn: "Data Structures and Advanced Programming",
        nameZh: "数据结构与高级程序设计",
        credits: 4,
        category: "major-core",
      },
      {
        code: "CSC4120",
        nameEn: "Design and Analysis of Algorithms",
        nameZh: "算法设计及分析",
        credits: 3,
        category: "major-core",
        note: "可选 CSC4120H",
        equivalentCodes: ["CSC4120H"],
      },
      {
        code: "DDA3020",
        nameEn: "Machine Learning",
        nameZh: "机器学习",
        credits: 3,
        category: "major-core",
        note: "可选 DDA3020H",
        equivalentCodes: ["DDA3020H"],
      },

      // Major Elective
      {
        code: "CSC2003",
        nameEn: "Introduction to Java Programming",
        nameZh: "Java程序设计导论",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "CSC3002",
        nameEn: "C/C++ Programming",
        nameZh: "C/C++程序设计",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "CSC3120",
        nameEn: "Principles of Programming Languages",
        nameZh: "程序设计语言原理",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "CSC3170",
        nameEn: "Database System",
        nameZh: "数据库系统",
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
        nameZh: "软件工程",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "CSC4100",
        nameEn: "Natural Language Processing",
        nameZh: "自然语言处理",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "DDA4080",
        nameEn: "Capstone Project",
        nameZh: "毕业设计",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "DDA4220",
        nameEn: "Deep Learning and Applications",
        nameZh: "深度学习与应用",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "ECE4016",
        nameEn: "Computer Networks",
        nameZh: "计算机网络",
        credits: 3,
        category: "major-elective",
        note: "Group (a)",
      },
      {
        code: "FIN3380",
        nameEn: "Financial Data Analysis with AI Tools",
        nameZh: "金融数据分析与AI工具",
        credits: 3,
        category: "major-elective",
        note: "Group (b)",
      },
      {
        code: "STA3005",
        nameEn: "Statistical Computing",
        nameZh: "统计计算",
        credits: 3,
        category: "major-elective",
        note: "Group (b)",
      },
    ],
  },
  {
    id: "econ-biz-2026",
    name: "Economics - Business Economics 经济学（商务经济学专修）",
    type: "major",
    schemeCreditsRequired: 69,
    universityTotalReference: 120,
    modules: [
      {
        id: "school-package",
        label: "1. 学院课程 Required School Package",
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
        label: "3. 选修科目 Major Elective Courses",
        requiredCredits: 21,
        estimatedCourseCredits: 3,
        ruleHint: "至少 12 学分来自 ECO 开头科目；2027-28 第一学期前修读 ECO3390 为 2 学分",
      },
    ],
    courses: [
      // School Package
      {
        code: "ACT2111",
        nameEn: "Introductory Financial Accounting",
        nameZh: "财务会计导论",
        credits: 3,
        category: "school-package",
      },
      {
        code: "ACT4253",
        nameEn: "Business Ethics and Corporate Social Responsibility",
        nameZh: "商业道德与企业社会责任",
        credits: 3,
        category: "school-package",
      },
      {
        code: "DMS2030",
        nameEn: "Operations Management",
        nameZh: "运营管理",
        credits: 3,
        category: "school-package",
      },
      {
        code: "ECO2011",
        nameEn: "Introductory Microeconomics",
        nameZh: "微观经济学导论",
        credits: 3,
        category: "school-package",
      },
      {
        code: "ECO2121H",
        nameEn: "Honours Introductory Statistics",
        nameZh: "统计学导论荣誉课程",
        credits: 3,
        category: "school-package",
        note: "通过 STA2001/2001H 可豁免",
        equivalentCodes: ["STA2001", "STA2001H"],
      },
      {
        code: "FIN2010",
        nameEn: "Financial Management",
        nameZh: "财务管理",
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
        nameZh: "智能商务技术：概论",
        credits: 3,
        category: "school-package",
      },
      {
        code: "MKT2010",
        nameEn: "Marketing Management",
        nameZh: "市场管理",
        credits: 3,
        category: "school-package",
      },

      // Major Required
      {
        code: "ECO2021",
        nameEn: "Introductory Macroeconomics",
        nameZh: "宏观经济学导论",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3011",
        nameEn: "Intermediate Microeconomics",
        nameZh: "中级微观经济学",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3021",
        nameEn: "Intermediate Macroeconomics",
        nameZh: "中级宏观经济学",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3080",
        nameEn: "Machine Learning for Business",
        nameZh: "商业运用中的机器学习",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3090",
        nameEn: "Machine Learning for Financial Economics",
        nameZh: "机器学习与金融经济学",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3121",
        nameEn: "Introductory Econometrics",
        nameZh: "计量经济学导论",
        credits: 3,
        category: "major-core",
      },
      {
        code: "MAT1001",
        nameEn: "Calculus I",
        nameZh: "微积分(一)",
        credits: 3,
        category: "major-core",
      },

      // Major Elective
      {
        code: "ECO3110",
        nameEn: "Behavioral Economics",
        nameZh: "行为经济学",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3150",
        nameEn: "Digital Economics: Theory and Applications",
        nameZh: "数字经济学：理论与应用",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3160",
        nameEn: "Game Theory and Business Strategy",
        nameZh: "博弈论与商业战略",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3211",
        nameEn: "Quantitative Methods for Policy Evaluation",
        nameZh: "政策评估的计量方法",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3390",
        nameEn: "Directed Reading in Economics",
        nameZh: "经济学指导阅读",
        credits: 2,
        category: "major-elective",
        note: "2027-28 第一学期前修读为 2 学分",
      },
      {
        code: "ECO3430",
        nameEn: "Public Finance",
        nameZh: "财政学",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3610",
        nameEn: "International Trade",
        nameZh: "国际贸易",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3710",
        nameEn: "China Economy",
        nameZh: "中国经济",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO4121",
        nameEn: "Intermediate Econometrics",
        nameZh: "中级计量经济学",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "FIN4210",
        nameEn: "Corporate Finance",
        nameZh: "公司金融学",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "MAT2040",
        nameEn: "Linear Algebra",
        nameZh: "线性代数",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "STA3010",
        nameEn: "Regression Analysis",
        nameZh: "回归分析",
        credits: 3,
        category: "major-elective",
      },
    ],
  },
  {
    id: "econ-sci-2026",
    name: "Economics - Economic Science (Honours) 经济学（经济科学荣誉方向）",
    type: "major",
    schemeCreditsRequired: 63,
    universityTotalReference: 120,
    modules: [
      {
        id: "school-package",
        label: "1. 学院课程 Required School Package",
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
        label: "3. 选修科目 Major Elective Courses",
        requiredCredits: 21,
        estimatedCourseCredits: 3,
      },
    ],
    courses: [
      // School Package
      {
        code: "ECO3011",
        nameEn: "Intermediate Microeconomics",
        nameZh: "中级微观经济学",
        credits: 3,
        category: "school-package",
      },
      {
        code: "STA2001",
        nameEn: "Probability and Statistics I",
        nameZh: "概率及统计(一)",
        credits: 3,
        category: "school-package",
        note: "可选 STA2001H",
        equivalentCodes: ["STA2001H"],
      },

      // Major Required
      {
        code: "BMA2010",
        nameEn: "Programming for Business",
        nameZh: "商业编程",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3021",
        nameEn: "Intermediate Macroeconomics",
        nameZh: "中级宏观经济学",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3080",
        nameEn: "Machine Learning for Business",
        nameZh: "商业运用中的机器学习",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3090",
        nameEn: "Machine Learning for Financial Economics",
        nameZh: "机器学习与金融经济学",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3121",
        nameEn: "Introductory Econometrics",
        nameZh: "计量经济学导论",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO3211",
        nameEn: "Quantitative Methods for Policy Evaluation",
        nameZh: "政策评估的计量方法",
        credits: 3,
        category: "major-core",
      },
      {
        code: "ECO4121",
        nameEn: "Intermediate Econometrics",
        nameZh: "中级计量经济学",
        credits: 3,
        category: "major-core",
      },
      {
        code: "MAT1001",
        nameEn: "Calculus I",
        nameZh: "微积分(一)",
        credits: 3,
        category: "major-core",
      },
      {
        code: "MAT1002B",
        nameEn: "Calculus II (B)",
        nameZh: "微积分(二)(B)",
        credits: 3,
        category: "major-core",
        note: "通过 MAT1002 可豁免",
        equivalentCodes: ["MAT1002"],
      },
      {
        code: "MAT2040",
        nameEn: "Linear Algebra",
        nameZh: "线性代数",
        credits: 3,
        category: "major-core",
      },
      {
        code: "SME4001",
        nameEn: "Honours Thesis",
        nameZh: "荣誉论文",
        credits: 3,
        category: "major-core",
      },
      {
        code: "STA2002",
        nameEn: "Probability and Statistics II",
        nameZh: "概率及统计(二)",
        credits: 3,
        category: "major-core",
        note: "可选 STA2002H",
        equivalentCodes: ["STA2002H"],
      },

      // Major Elective
      {
        code: "ECO3160",
        nameEn: "Game Theory and Business Strategy",
        nameZh: "博弈论与商业战略",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3430",
        nameEn: "Public Finance",
        nameZh: "财政学",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO3650",
        nameEn: "Development Economics",
        nameZh: "发展经济学",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "ECO4001",
        nameEn: "Environmental Economics and Policy",
        nameZh: "环境经济学与政策",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "MAT3007",
        nameEn: "Optimization",
        nameZh: "最优化",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "MAT3280",
        nameEn: "Probability Theory",
        nameZh: "概率论",
        credits: 3,
        category: "major-elective",
      },
      {
        code: "STA3020",
        nameEn: "Statistical Inference",
        nameZh: "统计推断",
        credits: 3,
        category: "major-elective",
      },
    ],
  },
];

const MANUAL_MINOR_PLANS: ProgramPlan[] = [
  {
    id: "none",
    name: "无副修 No Minor",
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
        label: "2. 副修选修科目 Minor Elective Courses",
        requiredCredits: 9,
        estimatedCourseCredits: 3,
        ruleHint: "选修 9 学分，其中至少 3 学分为 3000+ 程度及 3 学分为 4000 程度",
      },
    ],
    courses: [
      // Required (9 units)
      {
        code: "URM2010",
        nameEn: "Cities, Society and Environment",
        nameZh: "城市、社会与环境",
        credits: 3,
        category: "minor-core",
      },
      {
        code: "URM2040",
        nameEn: "Principles and Application of GIS in Urban Management",
        nameZh: "城市管理地理信息系统的原理和应用",
        credits: 3,
        category: "minor-core",
      },
      {
        code: "URM3010",
        nameEn: "Urban Sustainability",
        nameZh: "城市可持续性",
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
        nameZh: "全球环境挑战",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "GEC2111",
        nameEn: "Social History of Guangdong-Hong Kong-Macao Greater Bay Area",
        nameZh: "粤港澳大湾区社会史",
        credits: 3,
        category: "minor-elective",
        note: "2000 程度",
      },
      {
        code: "GEC2114",
        nameEn: "The History of Hong Kong",
        nameZh: "香港历史",
        credits: 3,
        category: "minor-elective",
        note: "2000 程度",
      },
      {
        code: "GEC3104",
        nameEn: "Tradition and Modernity: Cities in Chinese History",
        nameZh: "传统与现代：明清以来的中国城市史",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "GLB3060",
        nameEn: "Global Change and Environmental Sustainability",
        nameZh: "全球变化与环境可持续性",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "URM2020",
        nameEn: "Urban Economics",
        nameZh: "城市经济学",
        credits: 3,
        category: "minor-elective",
        note: "2000 程度",
      },
      {
        code: "URM2110",
        nameEn: "Introduction to Urban Remote Sensing",
        nameZh: "城市遥感简介",
        credits: 3,
        category: "minor-elective",
        note: "2000 程度",
      },
      {
        code: "URM3020",
        nameEn: "Research Methods for Urban Studies",
        nameZh: "城市学研究方法",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "URM3030",
        nameEn: "Urban Environmental Management and Policy",
        nameZh: "城市环境管理与政策",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "URM3110",
        nameEn: "Urban History and Culture",
        nameZh: "城市历史与文化学",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "URM3120",
        nameEn: "Population, Urbanization and Sustainability",
        nameZh: "人口、城市化与可持续性",
        credits: 3,
        category: "minor-elective",
        note: "3000+ 程度",
      },
      {
        code: "URM3130",
        nameEn: "Globalization and Cities",
        nameZh: "全球化与城市",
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
        nameZh: "城市数据与分析学",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4030",
        nameEn: "Urban Management and Public Policy",
        nameZh: "城市管理与公共政策",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4110",
        nameEn: "Urban Security and Risk Management",
        nameZh: "城市安全与风险管理",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4120",
        nameEn: "Urban Housing and Land Market",
        nameZh: "城市住房与土地市场",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4130",
        nameEn: "Urban Transportation System",
        nameZh: "城市交通运输系统",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4140",
        nameEn: "Regional Development of the Guangdong-Hong Kong-Macao Greater Bay Area",
        nameZh: "粤港澳大湾区区域发展",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4150",
        nameEn: "Urban Spatial Analysis and Modeling",
        nameZh: "城市空间分析与建模",
        credits: 3,
        category: "minor-elective",
        note: "4000 程度",
      },
      {
        code: "URM4160",
        nameEn: "Special Topics in Urban Studies and Management",
        nameZh: "城市研究与管理专题",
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
  if (MANUAL_MAJOR_IDS.has(plan.id)) return false;
  const key = plan.name.toLowerCase();
  if (key.includes("study scheme - cse ") || key.includes("study scheme - econ ")) {
    return false;
  }
  return true;
});

const EXTRA_MINOR_PLANS: ProgramPlan[] = GENERATED_MINOR_PLANS.filter(
  (plan) => !MANUAL_MINOR_IDS.has(plan.id),
);

export const MAJOR_PLANS: ProgramPlan[] = [...MANUAL_MAJOR_PLANS, ...EXTRA_MAJOR_PLANS];

export const MINOR_PLANS: ProgramPlan[] = [...MANUAL_MINOR_PLANS, ...EXTRA_MINOR_PLANS];

export const DEMO_PROGRESS_PRESET = {
  majorId: "econ-biz-2026",
  minorId: "urm-2023",
  completedCodes: ["ACT2111", "ECO2011", "MAT1001", "ECO2021", "ECO3011", "URM2010", "URM2040"],
};

export interface CourseProgramReference {
  readonly programId: string;
  readonly programName: string;
  readonly programType: ProgramPlan["type"];
  readonly category: ModuleCategory;
  readonly course: CourseRequirementItem;
  readonly matchedViaEquivalent: boolean;
}

export interface ModuleSummaryStat {
  readonly id: ModuleCategory;
  readonly label: string;
  readonly requiredCredits: number;
  readonly courseCount: number;
  readonly totalListedCredits: number;
}

export interface ProgramSummaryStats {
  readonly programId: string;
  readonly programName: string;
  readonly type: ProgramPlan["type"];
  readonly schemeCreditsRequired: number;
  readonly universityTotalReference: number | undefined;
  readonly isPlaceholder: boolean;
  readonly moduleCount: number;
  readonly totalCourses: number;
  readonly uniqueCourseCount: number;
  readonly totalListedCredits: number;
  readonly categories: readonly ModuleSummaryStat[];
}

export interface ProgramCourseQueryOptions {
  includeEquivalents?: boolean;
}

export interface FindProgramsForCourseOptions {
  type?: ProgramPlan["type"];
  category?: ModuleCategory;
  includeEquivalents?: boolean;
  includePlaceholders?: boolean;
}

const VALID_MODULE_CATEGORIES: ReadonlySet<string> = new Set<ModuleCategory>([
  "school-package",
  "major-core",
  "major-elective",
  "minor-core",
  "minor-elective",
]);

function isValidModuleCategory(category: unknown): category is ModuleCategory {
  return typeof category === "string" && VALID_MODULE_CATEGORIES.has(category);
}

function isValidProgramType(type: unknown): type is ProgramPlan["type"] {
  return type === "major" || type === "minor";
}

function normalizeProgramId(id: unknown): string {
  if (typeof id !== "string") return "";
  return id.trim().toLowerCase();
}

function sanitizePositiveNumber(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function cloneCourseRequirementItem(course: CourseRequirementItem): CourseRequirementItem {
  const cloned: CourseRequirementItem = { ...course };
  if (course.equivalentCodes) {
    cloned.equivalentCodes = [...course.equivalentCodes];
  }
  return cloned;
}

function cloneCourseProgramReference(ref: CourseProgramReference): CourseProgramReference {
  return {
    programId: ref.programId,
    programName: ref.programName,
    programType: ref.programType,
    category: ref.category,
    course: cloneCourseRequirementItem(ref.course),
    matchedViaEquivalent: ref.matchedViaEquivalent,
  };
}

function cloneProgramSummaryStats(stats: ProgramSummaryStats): ProgramSummaryStats {
  return {
    ...stats,
    categories: stats.categories.map((cat) => ({ ...cat })),
  };
}

/**
 * Safely normalizes a course code by trimming, collapsing all internal whitespace,
 * and converting to uppercase. Returns `""` for non-string or blank inputs.
 */
export function normalizeRequirementCourseCode(code: unknown): string {
  if (typeof code !== "string") return "";
  const trimmed = code.trim();
  if (!trimmed) return "";
  return trimmed.replace(/\s+/g, "").toUpperCase();
}

/**
 * Returns true when a program plan is complete (not a placeholder skeleton and
 * contains no `TODO-` placeholder course codes).
 */
export function isCompleteProgramPlan(plan: ProgramPlan | null | undefined): boolean {
  if (!plan || typeof plan !== "object") return false;
  if (plan.placeholder === true) return false;
  if (!Array.isArray(plan.courses)) return false;
  return !plan.courses.some((course) =>
    normalizeRequirementCourseCode(course?.code).startsWith("TODO-"),
  );
}

interface IndexedCourseReference extends CourseProgramReference {
  readonly isPlaceholderProgram: boolean;
}

interface DegreeRequirementsIndex {
  readonly majorById: ReadonlyMap<string, ProgramPlan>;
  readonly minorById: ReadonlyMap<string, ProgramPlan>;
  readonly programById: ReadonlyMap<string, ProgramPlan>;
  readonly activeMajors: readonly ProgramPlan[];
  readonly activeMinors: readonly ProgramPlan[];
  readonly coursesByProgramAndCategory: ReadonlyMap<
    string,
    ReadonlyMap<ModuleCategory, readonly CourseRequirementItem[]>
  >;
  readonly directCourseCodesByProgram: ReadonlyMap<string, ReadonlySet<string>>;
  readonly allCourseCodesByProgram: ReadonlyMap<string, ReadonlySet<string>>;
  readonly courseReferencesByCode: ReadonlyMap<string, readonly IndexedCourseReference[]>;
  readonly summaryStatsCache: Map<string, ProgramSummaryStats>;
}

let cachedRequirementsIndex: DegreeRequirementsIndex | null = null;

function buildRequirementsIndex(): DegreeRequirementsIndex {
  const majorById = new Map<string, ProgramPlan>();
  const minorById = new Map<string, ProgramPlan>();
  const programById = new Map<string, ProgramPlan>();
  const activeMajors: ProgramPlan[] = [];
  const activeMinors: ProgramPlan[] = [];
  const coursesByProgramAndCategory = new Map<
    string,
    Map<ModuleCategory, CourseRequirementItem[]>
  >();
  const directCourseCodesByProgram = new Map<string, Set<string>>();
  const allCourseCodesByProgram = new Map<string, Set<string>>();
  const courseReferencesByCode = new Map<string, IndexedCourseReference[]>();

  const indexPlan = (plan: ProgramPlan) => {
    const normalizedId = normalizeProgramId(plan.id);
    if (!normalizedId) return;

    if (plan.type === "major") {
      if (!majorById.has(normalizedId)) {
        majorById.set(normalizedId, plan);
      }
      if (isCompleteProgramPlan(plan)) {
        activeMajors.push(plan);
      }
    } else if (plan.type === "minor") {
      if (!minorById.has(normalizedId)) {
        minorById.set(normalizedId, plan);
      }
      if (isCompleteProgramPlan(plan)) {
        activeMinors.push(plan);
      }
    }

    if (!programById.has(normalizedId)) {
      programById.set(normalizedId, plan);
    }

    const categoryMap = new Map<ModuleCategory, CourseRequirementItem[]>();
    const directCodes = new Set<string>();
    const allCodes = new Set<string>();
    const isPlaceholderProgram = !isCompleteProgramPlan(plan);

    for (const course of plan.courses) {
      if (isValidModuleCategory(course.category)) {
        let bucket = categoryMap.get(course.category);
        if (!bucket) {
          bucket = [];
          categoryMap.set(course.category, bucket);
        }
        bucket.push(course);
      }

      const primaryCode = normalizeRequirementCourseCode(course.code);
      if (primaryCode) {
        directCodes.add(primaryCode);
        allCodes.add(primaryCode);

        let refs = courseReferencesByCode.get(primaryCode);
        if (!refs) {
          refs = [];
          courseReferencesByCode.set(primaryCode, refs);
        }
        refs.push({
          programId: plan.id,
          programName: plan.name,
          programType: plan.type,
          category: course.category,
          course,
          matchedViaEquivalent: false,
          isPlaceholderProgram,
        });
      }

      if (course.equivalentCodes) {
        const seenEquivalents = new Set<string>();
        for (const eq of course.equivalentCodes) {
          const normalizedEq = normalizeRequirementCourseCode(eq);
          if (!normalizedEq || normalizedEq === primaryCode || seenEquivalents.has(normalizedEq)) {
            continue;
          }
          seenEquivalents.add(normalizedEq);
          allCodes.add(normalizedEq);

          let refs = courseReferencesByCode.get(normalizedEq);
          if (!refs) {
            refs = [];
            courseReferencesByCode.set(normalizedEq, refs);
          }
          refs.push({
            programId: plan.id,
            programName: plan.name,
            programType: plan.type,
            category: course.category,
            course,
            matchedViaEquivalent: true,
            isPlaceholderProgram,
          });
        }
      }
    }

    coursesByProgramAndCategory.set(normalizedId, categoryMap);
    directCourseCodesByProgram.set(normalizedId, directCodes);
    allCourseCodesByProgram.set(normalizedId, allCodes);
  };

  for (const plan of MAJOR_PLANS) {
    indexPlan(plan);
  }
  for (const plan of MINOR_PLANS) {
    indexPlan(plan);
  }

  return {
    majorById,
    minorById,
    programById,
    activeMajors,
    activeMinors,
    coursesByProgramAndCategory,
    directCourseCodesByProgram,
    allCourseCodesByProgram,
    courseReferencesByCode,
    summaryStatsCache: new Map<string, ProgramSummaryStats>(),
  };
}

function getRequirementsIndex(): DegreeRequirementsIndex {
  if (!cachedRequirementsIndex) {
    cachedRequirementsIndex = buildRequirementsIndex();
  }
  return cachedRequirementsIndex;
}

/**
 * O(1) lookup for a major program plan by ID (case-insensitive, trimmed).
 */
export function getMajorPlanById(id: unknown): ProgramPlan | undefined {
  const normalizedId = normalizeProgramId(id);
  if (!normalizedId) return undefined;
  return getRequirementsIndex().majorById.get(normalizedId);
}

/**
 * O(1) lookup for a minor program plan by ID (case-insensitive, trimmed).
 */
export function getMinorPlanById(id: unknown): ProgramPlan | undefined {
  const normalizedId = normalizeProgramId(id);
  if (!normalizedId) return undefined;
  return getRequirementsIndex().minorById.get(normalizedId);
}

/**
 * O(1) lookup for any program plan by ID, optionally restricted to `"major"` or `"minor"`.
 */
export function getProgramPlanById(
  id: unknown,
  type?: ProgramPlan["type"],
): ProgramPlan | undefined {
  const normalizedId = normalizeProgramId(id);
  if (!normalizedId) return undefined;
  const index = getRequirementsIndex();
  if (type === undefined) {
    return index.programById.get(normalizedId);
  }
  if (!isValidProgramType(type)) return undefined;
  return type === "major" ? index.majorById.get(normalizedId) : index.minorById.get(normalizedId);
}

/**
 * Returns complete (non-placeholder) program plans, optionally filtered by `"major"` or `"minor"`.
 */
export function getActiveProgramPlans(type?: ProgramPlan["type"]): ProgramPlan[] {
  const index = getRequirementsIndex();
  if (type === undefined) {
    return [...index.activeMajors, ...index.activeMinors];
  }
  if (!isValidProgramType(type)) return [];
  return type === "major" ? [...index.activeMajors] : [...index.activeMinors];
}

/**
 * O(1) indexed lookup of all courses belonging to a specific requirement category within a program.
 * Returns defensive clones so caller mutations cannot corrupt internal indexes.
 */
export function getCoursesByCategory(
  programId: unknown,
  category: unknown,
): CourseRequirementItem[] {
  const normalizedId = normalizeProgramId(programId);
  if (!normalizedId || !isValidModuleCategory(category)) return [];
  const courses = getRequirementsIndex()
    .coursesByProgramAndCategory.get(normalizedId)
    ?.get(category);
  if (!courses) return [];
  return courses.map(cloneCourseRequirementItem);
}

/**
 * Returns a fresh Set of normalized course codes included in the specified program.
 * Includes `equivalentCodes` by default (`includeEquivalents: true`).
 */
export function getProgramCourseCodes(
  programId: unknown,
  options?: ProgramCourseQueryOptions,
): Set<string> {
  const normalizedId = normalizeProgramId(programId);
  if (!normalizedId) return new Set<string>();
  const index = getRequirementsIndex();
  const includeEquivalents = options?.includeEquivalents !== false;
  const codeSet = includeEquivalents
    ? index.allCourseCodesByProgram.get(normalizedId)
    : index.directCourseCodesByProgram.get(normalizedId);
  return codeSet ? new Set<string>(codeSet) : new Set<string>();
}

/**
 * O(1) membership check for whether a program includes a given course code.
 * Normalizes course code and program ID safely; includes `equivalentCodes` by default.
 */
export function programIncludesCourse(
  programId: unknown,
  courseCode: unknown,
  options?: ProgramCourseQueryOptions,
): boolean {
  const normalizedId = normalizeProgramId(programId);
  const normalizedCode = normalizeRequirementCourseCode(courseCode);
  if (!normalizedId || !normalizedCode) return false;
  const index = getRequirementsIndex();
  const includeEquivalents = options?.includeEquivalents !== false;
  const codeSet = includeEquivalents
    ? index.allCourseCodesByProgram.get(normalizedId)
    : index.directCourseCodesByProgram.get(normalizedId);
  return codeSet ? codeSet.has(normalizedCode) : false;
}

/**
 * O(1) reverse lookup returning all program & requirement-category references that include
 * the given course code (directly or via `equivalentCodes`).
 */
export function findProgramsForCourse(
  courseCode: unknown,
  options?: FindProgramsForCourseOptions,
): CourseProgramReference[] {
  const normalizedCode = normalizeRequirementCourseCode(courseCode);
  if (!normalizedCode) return [];

  if (options?.type !== undefined && !isValidProgramType(options.type)) {
    return [];
  }
  if (options?.category !== undefined && !isValidModuleCategory(options.category)) {
    return [];
  }

  const refs = getRequirementsIndex().courseReferencesByCode.get(normalizedCode);
  if (!refs) return [];

  const includeEquivalents = options?.includeEquivalents !== false;
  const includePlaceholders = options?.includePlaceholders === true;
  const filterType = options?.type;
  const filterCategory = options?.category;

  const result: CourseProgramReference[] = [];
  for (const ref of refs) {
    if (!includeEquivalents && ref.matchedViaEquivalent) continue;
    if (!includePlaceholders && ref.isPlaceholderProgram) continue;
    if (filterType !== undefined && ref.programType !== filterType) continue;
    if (filterCategory !== undefined && ref.category !== filterCategory) continue;
    result.push(cloneCourseProgramReference(ref));
  }
  return result;
}

/**
 * Returns lazy-memoized summary statistics for a program plan (credit totals, course counts,
 * and per-module breakdown). Returns `undefined` for unknown or malformed program IDs.
 */
export function getProgramSummaryStats(programId: unknown): ProgramSummaryStats | undefined {
  const normalizedId = normalizeProgramId(programId);
  if (!normalizedId) return undefined;

  const index = getRequirementsIndex();
  const cached = index.summaryStatsCache.get(normalizedId);
  if (cached) {
    return cloneProgramSummaryStats(cached);
  }

  const plan = index.programById.get(normalizedId);
  if (!plan) return undefined;

  const categoryMap = index.coursesByProgramAndCategory.get(normalizedId);
  const categories: ModuleSummaryStat[] = plan.modules.map((mod) => {
    const modCourses = categoryMap?.get(mod.id) ?? [];
    let totalListedCredits = 0;
    for (const course of modCourses) {
      totalListedCredits += sanitizePositiveNumber(course.credits);
    }
    return {
      id: mod.id,
      label: mod.label,
      requiredCredits: sanitizePositiveNumber(mod.requiredCredits),
      courseCount: modCourses.length,
      totalListedCredits,
    };
  });

  const uniqueCodes = new Set<string>();
  let totalListedCredits = 0;
  for (const course of plan.courses) {
    const code = normalizeRequirementCourseCode(course.code);
    if (code) uniqueCodes.add(code);
    totalListedCredits += sanitizePositiveNumber(course.credits);
  }

  const stats: ProgramSummaryStats = {
    programId: plan.id,
    programName: plan.name,
    type: plan.type,
    schemeCreditsRequired: sanitizePositiveNumber(plan.schemeCreditsRequired),
    universityTotalReference:
      plan.universityTotalReference !== undefined
        ? sanitizePositiveNumber(plan.universityTotalReference)
        : undefined,
    isPlaceholder: !isCompleteProgramPlan(plan),
    moduleCount: plan.modules.length,
    totalCourses: plan.courses.length,
    uniqueCourseCount: uniqueCodes.size,
    totalListedCredits,
    categories,
  };

  index.summaryStatsCache.set(normalizedId, stats);
  return cloneProgramSummaryStats(stats);
}

/**
 * Returns memoized summary statistics for all programs, optionally filtered by `"major"` or `"minor"`.
 */
export function getAllProgramSummaryStats(type?: ProgramPlan["type"]): ProgramSummaryStats[] {
  let plans: readonly ProgramPlan[];
  if (type === undefined) {
    plans = [...MAJOR_PLANS, ...MINOR_PLANS];
  } else if (type === "major") {
    plans = MAJOR_PLANS;
  } else if (type === "minor") {
    plans = MINOR_PLANS;
  } else {
    return [];
  }

  const results: ProgramSummaryStats[] = [];
  for (const plan of plans) {
    const stats = getProgramSummaryStats(plan.id);
    if (stats) {
      results.push(stats);
    }
  }
  return results;
}
