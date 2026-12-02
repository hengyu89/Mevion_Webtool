const menuData = [
  {
    id: "home",
    title: "首页"
  },
  {
    id: "tools",
    title: "TC Logger",
    children: [
      { id: "tool-error-analyzer", title: "Error Analyzer" },
      { id: "tool-tc-shift", title: "SM Layer Shift" },
      { id: "tool-patient-counter", title: "Patient Counter" },
      { id: "tool-tic-monitor", title: "TIC Temp & Pressure" },
      { id: "tool-daily-readings", title: "Daily Readings" },
      { id: "tool-daily-trends", title: "Automatic" }
    ]
  },
  {
    id: "daily-beam",
    title: "Daily Beam",
    children: [
      { id: "daily-tic-sweep", title: "TIC Sweep Analyzer" },
      { id: "daily-no-scanning", title: "No Scanning Analyzer" }
    ]
  }
];

const automaticDescription = "选择存储 TC Logs 文件夹，自动生成图表";
const tcLogSitePaths = Object.freeze({
  Tongji: "/opt/mevion/apps/2.9.1R7_PRODUCTION/logs/",
  CUCH: "/opt/mevion/apps/2.9.1R5_PRODUCTION/logs/",
  CJFH: "/opt/mevion/apps/2.8.2R8_PRODUCTION/logs/"
});

const pageContent = {
  home: {
    hero: {
      tag: "",
      title: "Service Analysis Toolkit",
      desc: "内部辅助工具，用于现场分析与日常参考。分析结果请以正式系统和流程为准；数据仅在本机处理，不会上传或留存。"
    },
    sections: [
      {
        title: "更新内容 v.2.2.1 — 2026/12/2",
        type: "text",
        content:
          "1. 新增自动化工具「Automatic」，可查看每日 05:00 点检数据和趋势图。<br>2. Automatic 支持两种导入方式：选择本机的 TC Logs 文件夹，或直接导入一份 Service Log CSV。",
        history: [
          {
            version: "v2.1.4",
            date: "2026/11/22",
            content:
              "1. 首页新 TC Logs 路径支持 Tongji、CUCH、CJFH 现场切换，默认 Tongji，并记住当前浏览器最后选择的现场；<br>2. 更新 Tongji 新 TC Logs 路径至 2.9.1R7，复制按钮随现场选择同步切换。"
          },
          {
            version: "v2.1.3",
            date: "2026/11/12",
            content: "1. 兼容 HALO Logs；<br>2. 优化 AA 相关报错的检测与信息摘取，包括 CV。"
          },
          {
            version: "v2.1.2",
            date: "2026/8/31",
            content:
              "1. 修复不完整日志中病人上下文串用导致 Frac / 射野归属错误；<br>2. 缺少计划打开消息时从 SESSION 路径推定开始时间，并以 ≈ 标记；<br>3. 治疗人数与治疗射野仅采用已落盘的治疗野剂量记录，不显示未见出束的定位、复位或选野活动；<br>4. HALO 下载的 TC Log 存在信息缺失风险；如需参考完整日志，建议通过 Bomgar 下载设备端原始 TC Log，并确认文件覆盖所需时间范围。"
          },
          {
            version: "v2.1.1",
            date: "2026/7/24",
            content:
              "1. 首页 UI 更新；<br>2. 在<strong>首页</strong>添加 Bomgar 和 Notepad++ 的常用搜索关键词，按<strong>右侧复制图标</strong>可快捷复制；<br>3. 添加常用工具 Error Analyzer，可筛选绝大多数 TC Logs 报错（如 Heap Free、Kuka Offline 等）；<br>4. 添加常用工具 No Scanning Analyzer，可绘制 Position 与 Sigma 图表，用于趋势分析。"
          },
          {
            version: "v2.0.1",
            date: "2026/7/1",
            content:
              "1. 更新 TC Logs 三个工具的部分 UI，更新病人计数器的算法方式；<br>2. 新添工具 TIC Sweep Analyzer，感谢陈龙！龙哥是超人！"
          }
        ]
      },
      {
        title: "常用工具",
        type: "toolDirectory",
        columns: [
          {
            title: "TC Logs",
            items: [
              {
                label: "Error Analyzer",
                desc: "整理 TC Log 报错信息",
                pageId: "tool-error-analyzer",
                icon: "!",
                tone: "alert"
              },
              {
                label: "SM Layer Shift",
                desc: "Layer Shift、Offset 计算与可视化",
                pageId: "tool-tc-shift",
                icon: "↔",
                tone: "motion"
              },
              {
                label: "Patient Counter",
                desc: "查看今日已治疗人数",
                pageId: "tool-patient-counter",
                icon: "#",
                tone: "patient"
              },
              {
                label: "TIC Temp & Pressure",
                desc: "TICs 温度与气压趋势",
                pageId: "tool-tic-monitor",
                icon: "°C",
                tone: "environment"
              },
              {
                label: "Daily Readings",
                desc: "提取 05:00 设备点检数据",
                pageId: "tool-daily-readings",
                icon: "5 am",
                tone: "readings"
              },
              {
                label: "Automatic",
                desc: automaticDescription,
                pageId: "tool-daily-trends",
                icon: "↗",
                tone: "readings"
              }
            ]
          },
          {
            title: "Daily",
            items: [
              {
                label: "TIC Sweep Analyzer",
                desc: "TIC Sweep 可视化分析",
                pageId: "daily-tic-sweep",
                icon: "∿",
                tone: "daily"
              },
              {
                label: "No Scanning Analyzer",
                desc: "Position 与 Sigma 趋势分析",
                pageId: "daily-no-scanning",
                icon: "◎",
                tone: "no-scanning"
              }
            ]
          },
          {
            title: "杂项",
            items: []
          }
        ]
      },
      {
        title: "常用关键词",
        type: "copyGroups",
        groups: [
          {
            title: "Bomgar 路径",
            items: [
              {
                label: "新 TC Logs",
                sitePaths: tcLogSitePaths
              },
              {
                label: "旧 TC Logs",
                value: "/backup_logs/MAIN/"
              },
              {
                label: "Service Log",
                value: "/backup_logs/SERVICE_PM/"
              },
              {
                label: "Daily Data",
                value: "/home/mevion/Desktop/daily test/"
              },
              {
                label: "Vacuum data",
                value: "/backup_logs/TMUX/"
              }
            ]
          },
          {
            title: "Notepad++ 搜索",
            items: [
              {
                label: "异常治疗中断",
                value: "abnormal termination"
              },
              {
                label: "Error- 类报错（需开正则表达式）",
                value: "ERROR-(?!4065\\b|4060\\b|46034\\b|26016\\b|26015\\b)\\d+"
              },
              {
                label: "Left OG Disabled",
                value: "MOTION_ERROR_GALIL_INVALID_BG_WHILE_DISABLED"
              },
              {
                label: "mACP 不满足",
                value: "mACP: Faulted"
              }
            ]
          }
        ]
      }
    ],
    side: []
  },

  tools: {
    hero: {
      tag: "",
      title: "TC Logger 相关工具",
      desc: "该菜单包含仅上传 TC Logger 即可生成数据的工具。"
    },
    sections: [
      {
        title: "常用工具",
        type: "toolLinks",
        items: [
          {
            label: "Error Analyzer",
            desc: "整理 TC Log 报错信息",
            pageId: "tool-error-analyzer"
          },
          {
            label: "SM Layer Shift",
            desc: "Layer Shift、Offset 计算与可视化",
            pageId: "tool-tc-shift"
          },
          {
            label: "Patient Counter",
            desc: "查看今日已治疗人数",
            pageId: "tool-patient-counter"
          },
          {
            label: "TIC Temp & Pressure",
            desc: "TICs 温度与气压趋势",
            pageId: "tool-tic-monitor"
          },
          {
            label: "Daily Readings",
            desc: "提取 05:00 设备点检数据",
            pageId: "tool-daily-readings"
          },
          {
            label: "Automatic",
            desc: automaticDescription,
            pageId: "tool-daily-trends"
          }
        ]
      }
    ],
    side: []
  },

  "daily-beam": {
    hero: {
      tag: "",
      title: "Daily Beam Analyzer",
      desc: "该菜单包含每日数据、周报分析相关工具。"
    },
    sections: [
      {
        title: "新功能",
        type: "toolLinks",
        items: [
          {
            label: "No Scanning Analyzer",
            desc: "Position 与 Sigma 趋势分析",
            pageId: "daily-no-scanning"
          }
        ]
      },
      {
        title: "常用工具",
        type: "toolLinks",
        items: [
          {
            label: "TIC Sweep Analyzer",
            desc: "TIC Sweep 可视化分析",
            pageId: "daily-tic-sweep"
          },
          {
            label: "No Scanning Analyzer",
            desc: "Position 与 Sigma 趋势分析",
            pageId: "daily-no-scanning"
          }
        ]
      }
    ],
    side: []
  },

  "daily-tic-sweep": {
    hero: {
      tag: "",
      title: "TIC Sweep Analyzer",
      desc: "分析 TIC Sweep Treatment Record，查看单脉冲 TIC、累计 TIC 和位置相关指标。"
    },
    sections: [
      {
        title: "工具区",
        type: "custom",
        customId: "ticSweepToolRoot"
      }
    ],
    side: []
  },

  "daily-no-scanning": {
    hero: {
      tag: "",
      title: "No Scanning Analyzer",
      desc: "批量导入 No Scanning Treatment Record，按记录汇总并绘制 Position 与 Sigma 趋势。"
    },
    sections: [
      {
        title: "工具区",
        type: "custom",
        customId: "noScanningToolRoot"
      }
    ],
    side: []
  },

  "tool-error-analyzer": {
    hero: {
      tag: "",
      title: "Error Analyzer",
      desc: "导入 TCLogger 文件，筛选并整理报错与异常中断信息。"
    },
    sections: [
      {
        title: "工具区",
        type: "custom",
        customId: "errorAnalyzerToolRoot"
      }
    ],
    side: []
  },

  "tool-tc-shift": {
    hero: {
      tag: "",
      title: "SM Layer Shift",
      desc: "拖入一个或多个 TCLogger 文件，自动提取 layer shift 数据并分析、计算、绘图。"
    },
    sections: [
      {
        title: "工具区",
        type: "custom",
        customId: "tcShiftToolRoot"
      }
    ],
    side: []
  },

  "tool-patient-counter": {
    hero: {
      tag: "",
      title: "Patient Counter",
      desc: "查看今日已治疗人数。"
    },
    sections: [
      {
        title: "工具区",
        type: "custom",
        customId: "patientCounterToolRoot"
      }
    ],
    side: []
  },

  "tool-tic-monitor": {
    hero: {
      tag: "",
      title: "TIC Temp & Pressure",
      desc: "导入 TCLogger 文件，提取 US TIC、DS TIC X、DS TIC Y 的温度和气压并绘图。"
    },
    sections: [
      {
        title: "工具区",
        type: "custom",
        customId: "ticMonitorToolRoot"
      }
    ],
    side: []
  },

  "tool-daily-trends": {
    hero: {
      tag: "",
      title: "Automatic",
      desc: "在「文件夹模式」下选择本机专门存放 TC Logs 的文件夹，或切换到「Service Log 模式」导入一份 Service Log CSV，即可查看每日 05:00 点检数据和各项参数的趋势。"
    },
    sections: [{ title: "工具区", type: "custom", customId: "dailyTrendsToolRoot" }],
    side: []
  },

  "tool-daily-readings": {
    hero: {
      tag: "",
      title: "Daily Readings",
      desc: "导入 TCLogger 文件，提取每天 05:00 自动记录的设备点检数据。"
    },
    sections: [
      {
        title: "工具区",
        type: "custom",
        customId: "dailyReadingsToolRoot"
      }
    ],
    side: []
  }
};
