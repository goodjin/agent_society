/**
 * 性能优化工具类
 * 提供防抖、节流、缓存等功能
 */

class PerformanceUtils {
  /**
   * 防抖函数 - 延迟执行
   * @param {Function} func 要执行的函数
   * @param {number} wait 等待时间(ms)
   * @returns {Function} 防抖后的函数
   */
  static debounce(func, wait = 300) {
    let timeout;
    return function executedFunction(...args) {
      const later = () => {
        clearTimeout(timeout);
        func.apply(this, args);
      };
      clearTimeout(timeout);
      timeout = setTimeout(later, wait);
    };
  }

  /**
   * 节流函数 - 限制执行频率
   * @param {Function} func 要执行的函数
   * @param {number} limit 时间间隔(ms)
   * @returns {Function} 节流后的函数
   */
  static throttle(func, limit = 100) {
    let inThrottle;
    return function(...args) {
      if (!inThrottle) {
        func.apply(this, args);
        inThrottle = true;
        setTimeout(() => inThrottle = false, limit);
      }
    };
  }

  /**
   * 渲染缓存
   */
  static createRenderCache(maxSize = 100) {
    const cache = new Map();
    const keys = [];

    return {
      get(key) {
        return cache.get(key);
      },
      set(key, value) {
        if (cache.size >= maxSize) {
          const oldestKey = keys.shift();
          cache.delete(oldestKey);
        }
        cache.set(key, value);
        keys.push(key);
      },
      clear() {
        cache.clear();
        keys.length = 0;
      },
      has(key) {
        return cache.has(key);
      }
    };
  }

  /**
   * 虚拟滚动管理器
   */
  static createVirtualScroll(options = {}) {
    const {
      itemHeight = 80,
      containerHeight = 600,
      overscan = 5
    } = options;

    return {
      getVisibleRange(scrollTop, totalCount) {
        const startIndex = Math.max(0, Math.floor(scrollTop / itemHeight) - overscan);
        const endIndex = Math.min(
          totalCount - 1,
          Math.ceil((scrollTop + containerHeight) / itemHeight) + overscan
        );
        return { startIndex, endIndex };
      },

      getTotalHeight(totalCount) {
        return totalCount * itemHeight;
      },

      getOffsetY(index) {
        return index * itemHeight;
      }
    };
  }

  /**
   * DOM 增量更新工具
   */
  static createDOMUpdater(containerId) {
    const container = document.getElementById(containerId);
    if (!container) {
      console.error(`Container ${containerId} not found`);
      return null;
    }

    const renderedItems = new Map(); // id -> element
    const itemIds = []; // 顺序的 ID 列表

    return {
      /**
       * 增量更新列表
       * @param {Array} items 新的数据项列表
       * @param {Function} renderItem 渲染单个项的函数
       * @param {Function} getId 获取 ID 的函数
       * @param {Function} onUpdate 可选的更新回调
       */
      update(items, renderItem, getId, onUpdate = null) {
        const newIds = items.map(getId);
        const newIdsSet = new Set(newIds);
        const oldIdsSet = new Set(itemIds);

        // 找出需要添加、删除、更新的项
        const toAdd = [];
        const toRemove = [];
        const toUpdate = [];

        // 检查新增项
        for (const id of newIds) {
          if (!oldIdsSet.has(id)) {
            toAdd.push(id);
          } else {
            toUpdate.push(id);
          }
        }

        // 检查删除项
        for (const id of itemIds) {
          if (!newIdsSet.has(id)) {
            toRemove.push(id);
          }
        }

        // 删除项
        for (const id of toRemove) {
          const element = renderedItems.get(id);
          if (element) {
            element.remove();
            renderedItems.delete(id);
          }
        }

        // 更新顺序和添加新项
        const fragment = document.createDocumentFragment();
        const existingElements = []; // 已存在的元素，需要重新排序
        const newElements = []; // 新创建的元素

        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          const id = getId(item);
          let element = renderedItems.get(id);

          if (!element) {
            // 创建新元素
            const tempDiv = document.createElement('div');
            tempDiv.innerHTML = renderItem(item);
            element = tempDiv.firstElementChild;
            element.dataset.id = id;

            renderedItems.set(id, element);
            newElements.push(element);
            fragment.appendChild(element);
          } else {
            // 更新现有元素（如果需要）
            if (onUpdate) {
              onUpdate(element, item);
            }
            existingElements.push({ element, index: i });
          }
        }

        // 批量插入新元素
        if (fragment.children.length > 0) {
          container.appendChild(fragment);
        }

        // 重新排序所有元素（包括新创建的）
        for (let i = 0; i < items.length; i++) {
          const id = newIds[i];
          const element = renderedItems.get(id);

          if (i === 0) {
            // 第一个元素
            if (element !== container.firstElementChild) {
              container.insertBefore(element, container.firstElementChild);
            }
          } else {
            // 后续元素，插入到前一个元素之后
            const prevId = newIds[i - 1];
            const prevElement = renderedItems.get(prevId);
            if (prevElement && element.nextSibling !== prevElement.nextSibling) {
              container.insertBefore(element, prevElement.nextSibling);
            }
          }
        }

        // 更新 ID 列表
        itemIds.length = 0;
        itemIds.push(...newIds);

        return {
          added: toAdd.length,
          removed: toRemove.length,
          updated: toUpdate.length
        };
      },

      /**
       * 清空所有内容
       */
      clear() {
        container.innerHTML = '';
        renderedItems.clear();
        itemIds.length = 0;
      },

      /**
       * 获取已渲染的元素
       */
      getElement(id) {
        return renderedItems.get(id);
      }
    };
  }

  /**
   * 检查两个数组是否相等
   */
  static arraysEqual(arr1, arr2) {
    if (arr1.length !== arr2.length) return false;
    for (let i = 0; i < arr1.length; i++) {
      if (arr1[i] !== arr2[i]) return false;
    }
    return true;
  }

  /**
   * 深度比较两个对象
   */
  static deepEqual(obj1, obj2) {
    return JSON.stringify(obj1) === JSON.stringify(obj2);
  }

  /**
   * 生成简单的哈希值
   */
  static hash(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    return hash.toString();
  }
}

// 导出到全局对象（浏览器环境）
if (typeof window !== 'undefined') {
  window.PerformanceUtils = PerformanceUtils;
}

// CommonJS 导出（Node.js 环境）
if (typeof module !== 'undefined' && module.exports) {
  module.exports = PerformanceUtils;
}
