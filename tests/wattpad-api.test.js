const axios = require('axios');
const config = require('../config');
const {
  parsePointsFromText,
  fetchWattpadData,
  fetchAllRepliesAndReturnAllComments
} = require('../backend/wattpad-api');

jest.mock('axios');

const weeklyComment = `@workingtired "the final edit" ch17 (rainbow 6pt) = 3
@mygoodbones "arjun and Teddy" ch15,16 (mods 4pt) = 8

Total = 11

@dawneverlywrites you can use my first log as an example if how to track your reads. some people log weekly and some wait until the end of the month and add all of their reads in one comment. I do mine weekly so they I don't forget`;

describe('parsePointsFromText', () => {
  test('should capture Total = 11 in a weekly reading log', () => {
    expect(parsePointsFromText(weeklyComment)).toEqual({
      maxPoints: 11,
      pointsFound: true
    });
  });

  test('should find a single points value', () => {
    const text = 'User has 42 points';
    
    const result = parsePointsFromText(text);
    
    expect(result.pointsFound).toBe(true);
    expect(result.maxPoints).toBe(42);
  });

  describe('Wattpad comment fetching', () => {
    beforeEach(() => {
      axios.get.mockReset();
    });

    test('should use the supported page limit and include comments from subsequent pages', async () => {
      const url = `https://www.wattpad.com/v5/comments/namespaces/parts/resources/${config.chapterId}/comments`;
      axios.get.mockImplementation(async (requestUrl, options) => {
        if (!options || options.params.limit !== 100) {
          throw new Error('Wattpad requires a page limit of at most 100');
        }
        if (!options.params.after) {
          return {
            data: {
              comments: [],
              pagination: { after: { namespace: 'comments', resourceId: 'next-page' } }
            }
          };
        }
        return {
          data: {
            comments: [{
              user: { name: 'pixelmum', avatar: 'avatar-url' },
              text: weeklyComment,
              commentId: { resourceId: 'weekly-log' },
              replyCount: 0
            }],
            pagination: {}
          }
        };
      });

      await expect(fetchWattpadData()).resolves.toEqual([
        { name: 'pixelmum', avatar: 'avatar-url', points: 11 }
      ]);
      expect(axios.get).toHaveBeenNthCalledWith(1, url, { params: { limit: 100 } });
      expect(axios.get).toHaveBeenNthCalledWith(2, url, {
        params: { limit: 100, after: 'next-page' }
      });
      expect(axios.get).toHaveBeenCalledTimes(2);
    });

    test('should fetch subsequent reply pages', async () => {
      const comment = { name: 'reader', text: 'Reading log', commentId: 'parent', replyCount: 2 };
      const reply = {
        user: { name: 'pixelmum', avatar: 'avatar-url' },
        text: weeklyComment,
        commentId: { resourceId: 'reply' }
      };
      axios.get
        .mockResolvedValueOnce({
          data: { comments: [], pagination: { after: { resourceId: 'next-replies' } } }
        })
        .mockResolvedValueOnce({ data: { comments: [reply], pagination: {} } });

      const comments = await fetchAllRepliesAndReturnAllComments([comment]);

      expect(comments).toEqual([comment, expect.objectContaining({
        name: 'pixelmum', text: weeklyComment, isReply: true, parentComment: 'parent'
      })]);
      expect(axios.get).toHaveBeenNthCalledWith(2,
        'https://www.wattpad.com/v5/comments/namespaces/comments/resources/parent/comments',
        { params: { limit: 100, after: 'next-replies' } });
      expect(axios.get).toHaveBeenCalledTimes(2);
    });

    test('should propagate a failed request instead of returning an empty leaderboard', async () => {
      const error = new Error('Wattpad request failed');
      axios.get.mockRejectedValueOnce(error);

      await expect(fetchWattpadData()).rejects.toThrow(error);
    });
  });

  test('should find the highest points value', () => {
    const text = 'User has 42 points and 75 points';
    
    const result = parsePointsFromText(text);
    
    expect(result.pointsFound).toBe(true);
    expect(result.maxPoints).toBe(75);
  });
  
  test('should handle different points formats', () => {
    const texts = [
      'User has 42 Points',
      'User has 42 points',
      'User has 42 Point',
      'User has 42 point',
      'User has 42pt',
      'User has 42pts',
      'User has 42 pt',
      'User has 42 pts'
    ];
    
    texts.forEach(text => {
      const result = parsePointsFromText(text);
      expect(result.pointsFound).toBe(true);
      expect(result.maxPoints).toBe(42);
    });
  });
  
  test('should handle "Final" and "Total" formats', () => {
    const texts = [
      'Final: 50',
      'final: 60',
      'Total: 70',
      'total: 80',
      'Final points: 90',
      'final points: 100',
      'Total points: 110',
      'total points: 120'
    ];
    
    texts.forEach((text, index) => {
      const result = parsePointsFromText(text);
      expect(result.pointsFound).toBe(true);
      expect(result.maxPoints).toBe(50 + index * 10);
    });
  });
  
  test('should handle complex reading list with calculations and final total', () => {
    const text = `I have read chapters 1-23 of "Mirror, Mirror" by @CemeteryFaerie (23 chapters); 
And chapters 1-32 of "Once in A Blue Moon" by @CemeteryFaerie (32 chapters).

Rainbows category; 3 points. 

55 chapters × 3 = 165

I have read chapters 12.1-12.9 of "A Failure of A High Elf" by @erifnidne (9 chapters).

Mods category; 4 points. 

9 chapters × 4 = 36

Total points for August: 1634`;
    
    const result = parsePointsFromText(text);
    
    expect(result.pointsFound).toBe(true);
    expect(result.maxPoints).toBe(1634); // Should pick 1634 as the highest value
  });
  
  test('should handle string with newline at end', () => {
    const text = "Total points for August: 1634\n";
    
    const result = parsePointsFromText(text);
    
    expect(result.pointsFound).toBe(true);
    expect(result.maxPoints).toBe(1634);
  });

  test('should handle "Total points for [month] = [number]" format', () => {
    const text = "Total points for October = 167";
    
    const result = parsePointsFromText(text);
    
    expect(result.pointsFound).toBe(true);
    expect(result.maxPoints).toBe(167);
  });

  test('should handle various "Total/Final for [month] = [number]" formats', () => {
    const texts = [
      'Total points for October = 167',
      'Total for October = 167',
      'Final for October = 167',
      'Total points for October: 167',
      'Total for October: 167',
      'total points for october = 167'
    ];
    
    texts.forEach(text => {
      const result = parsePointsFromText(text);
      expect(result.pointsFound).toBe(true);
      expect(result.maxPoints).toBe(167);
    });
  });

  test('should handle "Total Monthly Points: [number]" format', () => {
    const text = "Total Monthly Points: 60";
    
    const result = parsePointsFromText(text);
    
    expect(result.pointsFound).toBe(true);
    expect(result.maxPoints).toBe(60);
  });

  test('should handle "Total Monthly Points: [number]" format with emoji', () => {
    const text = "Total Monthly Points: 60 🌈";
    
    const result = parsePointsFromText(text);
    
    expect(result.pointsFound).toBe(true);
    expect(result.maxPoints).toBe(60);
  });
});