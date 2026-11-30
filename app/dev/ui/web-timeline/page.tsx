import { notFound } from 'next/navigation'
import WebTimeline, { type WebTimelineYear } from '@/components/web/timeline/WebTimeline'

export const metadata = {
  title: 'Web 时间线预览 · DEV',
  robots: { index: false, follow: false },
}

/**
 * Web 时间线「旅行的丝线」预览台（/dev/ui/web-timeline）
 *
 * 与其它 /dev/ui 页面同样的守则：生产构建下一律 404，避免开发工具暴露到线上。
 * 这里用固定的样例数据（真实生产内容的结构：3 年 / 6 段旅程 / 4 段回忆），
 * 方便在没有数据库的环境里反复调版式与动效。
 */
const FIXTURES: WebTimelineYear[] = [
  {
    year: 2026,
    entries: [
      {
        id: 101,
        type: 'travel',
        title: '毕业自驾新疆：从乌鲁木齐到独库公路，把青春开向雪山与湖泊',
        date: '2026-06-04T08:00:00.000Z',
        endDate: '2026-06-11T08:00:00.000Z',
        description:
          '说走就走的旅程，行程排得很紧，不是在车上就是在去车上的路上。独库公路的雪、赛里木湖的蓝，还有一路唱跑调的歌。',
        location: '新疆博尔塔拉',
        slug: 'post-ms21ivzf',
        cover: '/uploads/media/17-preview.jpg',
        albumTitle: '北疆的十二天',
        albumCover: '/uploads/media/17-preview.jpg',
        photoCount: 286,
        dayCount: 8,
      },
      {
        id: 102,
        type: 'travel',
        title: '广州：在烟火气与水花里，藏着我们的第三封情书',
        date: '2026-06-25T00:00:00.000Z',
        endDate: '2026-06-27T00:00:00.000Z',
        description: '凌晨的糖水铺、下雨的沙面、长隆的水花，和撑同一把伞的两个人。',
        location: '广东广州',
        slug: 'post-ms368uoc',
        cover: '/uploads/media/22-preview.jpg',
        albumTitle: '广州三日',
        photoCount: 94,
        dayCount: 3,
      },
      {
        id: 201,
        type: 'memory',
        title: '在赛里木湖边上，你把外套披给我',
        date: '2026-06-08T12:00:00.000Z',
        description: '风很大，湖水像一块翻过来的天。你说"别着凉"，然后自己缩成一团。',
        travelTitle: '毕业自驾新疆',
        mood: '心动',
      },
      {
        id: 103,
        type: 'travel',
        title: '杭州：桂花落满南山路的那几天',
        date: '2026-09-18T00:00:00.000Z',
        endDate: '2026-09-21T00:00:00.000Z',
        description: '满觉陇的桂花香、西湖的雾、还有一碗热到冒烟片儿川。',
        location: '浙江杭州',
        slug: 'post-hangzhou',
        cover: '/uploads/media/20-preview.jpg',
        albumTitle: '桂花与西湖',
        photoCount: 132,
        dayCount: 4,
      },
    ],
  },
  {
    year: 2024,
    entries: [
      {
        id: 104,
        type: 'travel',
        title: '厦门：海风把我们的名字吹到了鼓浪屿',
        date: '2024-05-01T00:00:00.000Z',
        endDate: '2024-05-04T00:00:00.000Z',
        description: '轮渡、榕树、老别墅的窗，和一场没有赶上的日落。',
        location: '福建厦门',
        slug: 'post-xiamen',
        cover: '/uploads/media/21-preview.jpg',
        albumTitle: '鼓浪屿的四天',
        photoCount: 168,
        dayCount: 4,
      },
      {
        id: 202,
        type: 'memory',
        title: '第一次一起坐过夜的硬卧',
        date: '2024-04-30T22:10:00.000Z',
        description: '上铺太矮，你笑我像个翻不了身的咸鱼。',
        travelTitle: '厦门',
        mood: '好笑',
      },
      {
        id: 203,
        type: 'memory',
        title: '在环岛路骑到没力气',
        date: '2024-05-02T16:00:00.000Z',
        description: '海风太舒服，谁都不肯先说要回去。',
        travelTitle: '厦门',
        mood: '开心',
      },
    ],
  },
  {
    year: 2023,
    entries: [
      {
        id: 105,
        type: 'travel',
        title: '喀什四日：和你在帕米尔的风里，骑过 15 小时硬座的青春',
        date: '2023-10-01T08:00:00.000Z',
        endDate: '2023-10-04T08:00:00.000Z',
        description:
          '国庆在喀什旅游的 4 天 3 晚：古城、香妃墓、自驾去白沙湖。小吃街的烤面筋到现在还记得。',
        location: '新疆喀什',
        slug: 'post-kashgar',
        cover: '/uploads/media/3-preview.jpg',
        albumTitle: '帕米尔的风',
        photoCount: 212,
        dayCount: 4,
      },
      {
        id: 106,
        type: 'travel',
        title: '乌鲁木齐的风，吹起我滚烫的青春与偏爱',
        date: '2023-09-09T08:00:00.000Z',
        description: '始于校园，忠于朝夕。这场始于 2022 年的遇见，是青春里最温柔的惊喜。',
        location: '新疆乌鲁木齐',
        slug: 'post-urumqi',
        cover: '/uploads/media/16-preview.jpg',
        photoCount: 76,
        dayCount: 2,
      },
      {
        id: 204,
        type: 'memory',
        title: '机场拥抱的那三十秒',
        date: '2023-09-12T20:00:00.000Z',
        description: '安检口外面，谁都不肯先松手，广播念了三遍名字。',
        travelTitle: '乌鲁木齐',
        mood: '不舍',
      },
    ],
  },
]

export default function DevWebTimelinePage() {
  if (process.env.NODE_ENV === 'production' && process.env.DEV_UI !== '1') {
    notFound()
  }
  return <WebTimeline years={FIXTURES} />
}
