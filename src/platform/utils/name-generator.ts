// @ts-nocheck
/**
 * 智能体姓名生成器
 *
 * 为每个智能体生成唯一的姓名,确保不会重复
 */

// 常见的中文名字
const SURNAMES = [
  '王', '李', '张', '刘', '陈', '杨', '赵', '黄', '周', '吴',
  '徐', '孙', '胡', '朱', '高', '林', '何', '郭', '马', '罗',
  '梁', '宋', '郑', '谢', '韩', '唐', '冯', '于', '董', '萧',
  '程', '曹', '袁', '邓', '许', '傅', '沈', '曾', '彭', '吕',
  '苏', '卢', '蒋', '蔡', '贾', '丁', '魏', '薛', '叶', '阎'
];

const MALE_NAMES = [
  '伟', '强', '磊', '洋', '勇', '军', '杰', '涛', '超', '明',
  '刚', '平', '辉', '鹏', '华', '飞', '鑫', '波', '斌', '宇',
  '建国', '建军', '志强', '晓明', '文博', '天宇', '浩然', '皓轩', '宇航', '赫'
];

const FEMALE_NAMES = [
  '静', '敏', '燕', '艳', '丽', '娟', '莉', '芳', '萍', '玲',
  '娜', '丹', '欣', '颖', '雪', '婷', '慧', '巧', '兰', '薇',
  '雨欣', '欣怡', '诗涵', '梦洁', '雅琪', '梓萱', '紫萱', '思涵', '佳琪', '宇航'
];

const NEUTRAL_NAMES = [
  '子轩', '浩宇', '皓轩', '宇轩', '浩然', '诗涵', '一诺', '欣怡',
  '子涵', '欣妍', '梓萱', '宇桐', '皓天', '雨泽', '子豪', '诗雅'
];

/**
 * 姓名生成器类
 */
class NameGenerator {
  constructor() {
    /** @type {Set<string>} 已使用的姓名集合 */
    this.usedNames = new Set();

    /** @type {Map<string, number>} 角色姓名计数器 */
    this.roleNameCounters = new Map();
  }

  /**
   * 为智能体生成唯一的姓名
   *
   * 生成策略:
   * 1. 如果提供了角色名称,基于角色生成相关姓名
   * 2. 确保生成的姓名不与已有智能体重复
   * 3. 如果重复,添加数字后缀
   *
   * @param {object} options - 生成选项
   * @param {string} options.roleName - 角色名称
   * @param {string} options.gender - 性别 ('male' | 'female' | 'neutral')
   * @param {Set<string>} options.existingNames - 已存在的姓名集合
   * @returns {string} 生成的姓名
   */
  generateName(options = {}) {
    const { roleName = '', gender = 'neutral', existingNames = new Set() } = options;

    let baseName = '';

    // 1. 根据角色名称生成相关姓名
    if (roleName) {
      baseName = this.generateNameByRole(roleName, gender);
    } else {
      // 随机生成姓名
      baseName = this.generateRandomName(gender);
    }

    // 2. 确保姓名唯一
    let finalName = baseName;
    let counter = 1;

    while (existingNames.has(finalName) || this.usedNames.has(finalName)) {
      counter++;
      finalName = `${baseName}${counter}`;
    }

    // 3. 记录已使用的姓名
    this.usedNames.add(finalName);

    // 4. 更新角色计数器
    if (roleName) {
      const count = this.roleNameCounters.get(roleName) || 0;
      this.roleNameCounters.set(roleName, count + 1);
    }

    return finalName;
  }

  /**
   * 根据角色名称生成相关姓名
   *
   * @param {string} roleName - 角色名称
   * @param {string} gender - 性别
   * @returns {string} 姓名
   */
  generateNameByRole(roleName, gender = 'neutral') {
    // 为不同角色生成合适的姓名
    const roleLower = roleName.toLowerCase();

    // 根据角色关键词选择合适的姓名
    if (roleLower.includes('程序') || roleLower.includes('开发') || roleLower.includes('工程师')) {
      return this.generateRandomName(gender, MALE_NAMES);
    }
    if (roleLower.includes('设计') || roleLower.includes('美术')) {
      return this.generateRandomName(gender, FEMALE_NAMES);
    }
    if (roleLower.includes('测试') || roleLower.includes('质检')) {
      return this.generateRandomName(gender, NEUTRAL_NAMES);
    }
    if (roleLower.includes('经理') || roleLower.includes('主管') || roleLower.includes('总监')) {
      return this.generateRandomName(gender, MALE_NAMES);
    }
    if (roleLower.includes('助理') || roleLower.includes('秘书')) {
      return this.generateRandomName(gender, FEMALE_NAMES);
    }

    // 默认随机生成
    return this.generateRandomName(gender);
  }

  /**
   * 随机生成姓名
   *
   * @param {string} gender - 性别
   * @param {string[]} customNames - 自定义名字列表
   * @returns {string} 姓名
   */
  generateRandomName(gender = 'neutral', customNames = null) {
    const surname = SURNAMES[Math.floor(Math.random() * SURNAMES.length)];

    let nameList;
    if (customNames) {
      nameList = customNames;
    } else {
      switch (gender) {
        case 'male':
          nameList = MALE_NAMES;
          break;
        case 'female':
          nameList = FEMALE_NAMES;
          break;
        default:
          nameList = NEUTRAL_NAMES;
      }
    }

    const givenName = nameList[Math.floor(Math.random() * nameList.length)];
    return surname + givenName;
  }

  /**
   * 添加已存在的姓名到记录中
   *
   * @param {string[]} names - 姓名数组
   */
  addExistingNames(names) {
    names.forEach(name => {
      this.usedNames.add(name);
    });
  }

  /**
   * 清除所有记录的姓名
   */
  clear() {
    this.usedNames.clear();
    this.roleNameCounters.clear();
  }

  /**
   * 获取指定角色的智能体数量
   *
   * @param {string} roleName - 角色名称
   * @returns {number} 数量
   */
  getRoleCount(roleName) {
    return this.roleNameCounters.get(roleName) || 0;
  }
}

// 导出单例实例
export const nameGenerator = new NameGenerator();

// 导出类
export { NameGenerator };
